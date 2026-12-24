import { isCheckResult, isCheckQuery } from '../generated/validate-records.js';
import type {DiagnosisStorage} from '../storage.js';
import {remember} from '@wombat/workspace';
import {within, type RecordOperation} from '@wombat/runtime';
import {
  CoreError, type Command, type CheckResult, type Finding, type AgentId,
} from '../contracts.js';
import path from 'node:path';
import { object, scopedPath } from '@wombat/workspace';
import {environmentSummary} from '../domain/environment.js';

type Action = Command;
type Check = Extract<Action, { action: 'check' }>;
type Find = Extract<Action, { action: 'check_findings' }>;
type Summary = NonNullable<CheckResult['summary']>;
const summaryBytes = 16 * 1024;
const evidenceBytes = 64 * 1024;
const invalidRecord = () => new CoreError('CHECK_CONFLICT', 'The check record is invalid or incomplete.');

function recordPath(root:string,id: string): string {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) {
    throw new CoreError('INVALID_ARGUMENT', 'Invalid check identifier.');
  }
  return path.join(root,'reports','check-'+id+'.json');
}

function preview(finding: Finding): Finding {
  const source = finding.evidence[0];
  const evidence = source ? [{ source: source.source, basis: source.basis, detail: source.detail,
    ...(source.line ? { line: source.line } : {}), ...(source.column ? { column: source.column } : {}) }] : [];
  return { ...finding, message: finding.message.length > 400 ? finding.message.slice(0, 399) + '…' : finding.message,
    evidence, ...(finding.evidence.length > evidence.length ? { evidenceOmitted: finding.evidence.length - evidence.length } : {}) };
}

function resultView(result: CheckResult, reportPath: string, selected: Finding[], exact: boolean): CheckResult {
  const totals: Summary['totals'] = { passed: 0, issue: 0, unconfirmed: 0, not_applicable: 0 };
  for (const finding of result.findings) totals[finding.status]++;
  const coverage = result.coverage;
  const omitted=Buffer.byteLength(JSON.stringify(result.harnesses??[]))>4096;
  const summary: Summary = { reportPath, totals, matched: selected.length, returned: selected.length,
    environment:environmentSummary(result,reportPath,omitted),
    coverage: { skillRoots: coverage?.skillRoots.length ?? 0, readFiles: coverage?.readFiles.length ?? 0,
      documents: coverage?.documents.length ?? 0, excluded: coverage?.excluded.length ?? 0 } };
  const view: CheckResult = { ...result, findings: [], summary,
    harnesses: omitted ? undefined : result.harnesses,
    coverage: coverage && { skillRoots: [], excluded: [], readFiles: [], documents: [], limits: coverage.limits } };
  const budget = exact ? evidenceBytes : summaryBytes;
  let bytes = Buffer.byteLength(JSON.stringify(view)) + 1;
  const reserve = (item: unknown, limit = budget) => {
    const next = bytes + Buffer.byteLength(JSON.stringify(item)) + 1;
    if (next > limit) return false;
    bytes = next;
    return true;
  };
  if (coverage && view.coverage) {
    const coverageBudget = Math.min(bytes + Math.floor(budget / 4), budget);
    for (const item of coverage.skillRoots) {
      if (!reserve(item, coverageBudget)) break;
      view.coverage.skillRoots.push(item);
    }
    for (const item of coverage.excluded) {
      if (!reserve(item, coverageBudget)) break;
      view.coverage.excluded.push(item);
    }
  }
  for (const finding of selected) {
    if (exact && reserve(finding)) view.findings.push(finding);
    else {
      const compact = preview(finding);
      if (!reserve(compact)) break;
      view.findings.push(compact);
    }
  }
  summary.returned = view.findings.length;
  if (Buffer.byteLength(JSON.stringify(view)) + 1 > budget) {
    throw new CoreError('RESOURCE_LIMIT', 'The check summary exceeds its output budget.');
  }
  return view;
}

export const actionable = (finding: Finding) => finding.status === 'issue' || finding.status === 'unconfirmed';

function prioritize(items: Finding[]): Finding[] {
  return [...items.filter(item => item.status === 'issue'),
    ...items.filter(item => item.status === 'unconfirmed'), ...items.filter(item => !actionable(item))];
}

const resolved = (finding: Finding) => finding.correspondence === 'matched' && finding.status === 'passed' &&
  (finding.previousStatus === 'issue' || finding.previousStatus === 'unconfirmed');

export function saveCheck(transaction: DiagnosisStorage, query: Check, result: CheckResult, signal?: AbortSignal, focused = false, operation?:RecordOperation): CheckResult {
  let ws;
  try { ws=transaction.files.open(result.project); }
  catch (error) { if (error instanceof CoreError) throw error; throw invalidRecord(); }
  const file=recordPath(ws.root,result.checkId);
  const selected = focused ? result.findings :
    result.findings.filter(item => actionable(item) || resolved(item) || item.correspondence === 'removed');
  const view = resultView(result, file, prioritize(selected), focused);
  if (signal?.aborted) throw new CoreError('CANCELLED', 'Cancelled');
  // Reports are replaceable views. Evidence and rechecks read only committed observations.
  const record={version:1,query,result};
  transaction(ws,store=>{
    store.save('check',result.checkId,record,0);
    if (operation) remember(store,operation,{id:result.checkId});
  });
  try {
    transaction.files.publishCheck(result.project,result.checkId,JSON.stringify(record), () => {
      if (signal?.aborted) throw new CoreError('CANCELLED', 'Cancelled');
    });
  } catch (error) {
    if (error instanceof CoreError) throw error;
    throw invalidRecord();
  }
  return view;
}

export function readCheck(transaction: DiagnosisStorage, project:string,id:string):{query:Check;result:CheckResult;file:string} {
  const ws=transaction.files.open(project);
  const file=recordPath(ws.root,id);
  const row=transaction(ws,store=>store.read('check',id));
  if (!row) throw new CoreError('CHECK_NOT_FOUND','Check record not found.');
  const record=row.value;
  if (!object(record) || record.version !== 1) throw invalidRecord();
  const {query}=record;
  if (!isCheckQuery(query) || !isCheckResult(record.result) || record.result.checkId!==id ||
      record.result.project!==ws.project || query.project!==ws.project) throw invalidRecord();
  return { query, result: record.result, file };
}

export function checkFindings(transaction: DiagnosisStorage, request: Find): CheckResult {
  const {result,file}=readCheck(transaction,request.project,request.checkId);
  const scope = request.path === undefined ? undefined : scopedPath(result.project, result.project, request.path);
  if (request.path !== undefined && !scope) throw new CoreError('INVALID_ARGUMENT', 'Use a relative path within the checked workspace.');
  if (request.findingId !== undefined && !result.findings.some(item => item.id === request.findingId)) {
    throw new CoreError('FINDING_NOT_FOUND', 'Finding does not belong to the selected check.');
  }
  const selected = result.findings.filter(item =>
    (request.findingId === undefined || item.id === request.findingId) &&
    (request.rule === undefined || item.rule === request.rule) &&
    (request.status !== undefined ? item.status === request.status : request.findingId !== undefined || actionable(item)) &&
    (!scope || item.evidence.some(entry => path.isAbsolute(entry.source) && within(scope, entry.source))));
  return resultView(result, file, prioritize(selected), request.findingId !== undefined);
}

export function findingForProposal(storage:DiagnosisStorage,project:string,agent:AgentId,ref:{checkId:string;findingId:string}) {
  const {result}=readCheck(storage,project,ref.checkId);
  const finding=result.findings.find(f=>f.id===ref.findingId && f.agent===agent && f.status==='issue');
  if (!finding || result.candidate || result.cwd!==result.project || result.truncated)
    throw new CoreError('CHECK_CONFLICT','Select a confirmed workspace issue for this agent.');
  return {id:'finding/'+ref.checkId+'/'+finding.id,rule:finding.rule,revision:finding.revision,
    subject:finding.subject,observation:finding.message};
}
