import { lstatSync } from 'node:fs';
import path from 'node:path';
import { CoreError } from '@wombat/protocol';
import type { AgentRequest as Request } from '@wombat/protocol';
import type { CheckResult, Finding } from '@wombat/protocol';
import { validateAgentRequest as validateRequest } from '@wombat/protocol';
import { validateHarnessResult as validateResult } from '@wombat/protocol';
import { assertDataOutside, atomicWrite, dataRoot, readRegular, within } from '../../infra/workspace-files.js';
import { object, scopedPath } from '../../infra/workspace-inventory.js';

type Action = Extract<Request, { method: 'harness' }>['params'];
type Check = Extract<Action, { action: 'check' }>;
type Find = Extract<Action, { action: 'check_findings' }>;
type Summary = NonNullable<CheckResult['summary']>;
const area = 'checks-v1';
const summaryBytes = 16 * 1024;
const evidenceBytes = 64 * 1024;
const invalidRecord = () => new CoreError('CHECK_CONFLICT', 'The check record is invalid or incomplete.');

function recordPath(id: string): string {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) {
    throw new CoreError('INVALID_ARGUMENT', 'Invalid check identifier.');
  }
  return path.join(dataRoot(area), id + '.json');
}

function preview(finding: Finding): Finding {
  const source = finding.evidence[0];
  const evidence = source ? [{ source: source.source, basis: source.basis, detail: source.detail,
    ...(source.line ? { line: source.line } : {}), ...(source.column ? { column: source.column } : {}) }] : [];
  return { ...finding, message: finding.message.length > 400 ? finding.message.slice(0, 399) + '…' : finding.message,
    evidence, ...(finding.evidence.length > evidence.length ? { evidenceOmitted: finding.evidence.length - evidence.length } : {}) };
}

function resultView(result: CheckResult, reportPath: string, selected: Finding[], exact: boolean): CheckResult {
  const totals: Summary['totals'] = { pass: 0, issue: 0, unconfirmed: 0, not_applicable: 0 };
  for (const finding of result.findings) totals[finding.status]++;
  const coverage = result.coverage;
  const summary: Summary = { reportPath, totals, matched: selected.length, returned: selected.length,
    coverage: { skillRoots: coverage?.skillRoots.length ?? 0, readFiles: coverage?.readFiles.length ?? 0,
      documents: coverage?.documents.length ?? 0, excluded: coverage?.excluded.length ?? 0 } };
  const view: CheckResult = { ...result, findings: [], summary,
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

const resolved = (finding: Finding) => finding.correspondence === 'matched' && finding.status === 'pass' &&
  (finding.previousStatus === 'issue' || finding.previousStatus === 'unconfirmed');

export function saveCheck(query: Check, result: CheckResult, signal?: AbortSignal, focused = false): CheckResult {
  assertDataOutside(result.project, area);
  let file: string;
  try { file = recordPath(result.checkId); }
  catch (error) { if (error instanceof CoreError) throw error; throw invalidRecord(); }
  if (within(result.project, file)) throw new CoreError('INVALID_ARGUMENT', 'Wombat data must be outside the inspected project.');
  const selected = focused ? result.findings :
    result.findings.filter(item => actionable(item) || resolved(item) || item.correspondence === 'removed');
  const view = resultView(result, file, prioritize(selected), focused);
  if (signal?.aborted) throw new CoreError('CANCELLED', 'Cancelled');
  // The same atomically published record backs both evidence queries and future rechecks.
  try {
    atomicWrite(file, JSON.stringify({ version: 1, query, result }), 0o600, () => {
      if (signal?.aborted) throw new CoreError('CANCELLED', 'Cancelled');
    });
  } catch (error) {
    if (error instanceof CoreError) throw error;
    throw invalidRecord();
  }
  return view;
}

export function readCheck(id: string): { query: Check; result: CheckResult; file: string } {
  const file = recordPath(id);
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (!info) throw new CoreError('CHECK_NOT_FOUND', 'Check record not found.');
  let record: unknown;
  try { record = JSON.parse(readRegular(file, info.size).text); }
  catch { throw invalidRecord(); }
  if (!object(record) || record.version !== 1) throw invalidRecord();
  const request: unknown = { method: 'harness', params: record.query };
  if (!validateRequest(request) || request.params.action !== 'check' || !validateResult(record.result) ||
      record.result.kind !== 'check' || record.result.checkId !== id) throw invalidRecord();
  return { query: request.params, result: record.result, file };
}

export function checkFindings(request: Find): CheckResult {
  const { result, file } = readCheck(request.checkId);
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

export function supportsRepair(project: string, changeId: string, evidence: { checkId: string; findingId: string }): boolean {
  const { result } = readCheck(evidence.checkId);
  return result.project === project && result.findings.some(finding =>
    finding.id === evidence.findingId && finding.changeId === changeId && finding.status === 'issue');
}
