import {scopedPath,type Agent,type Repair,type WorkspaceFacts,type WorkspaceFactReader} from '@wombat/workspace';
import type {DiagnosisStorage} from '../storage.js';
import { CoreError, type Command, type CheckResult, type Finding } from '../contracts.js';
import { digest } from '@wombat/runtime';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { actionable, readCheck, saveCheck } from './records.js';
import {inspectRule,type Rule,type Subject} from '../domain/rule.js';
import { evaluate } from '../domain/rules.js';


type Action = Command;
type Check = Extract<Action, { action: 'check' }>;
type Recheck = Extract<Action, { action: 'recheck' }>;
export type CheckPorts = {
  facts:WorkspaceFactReader;
  capture?:(inputs:WorkspaceFacts,explore:ReturnType<WorkspaceFactReader['observe']>['explore'])=>void;
  rules:ReadonlyMap<string,Rule>;
  assembly(agents:Agent[]):string;
  repairs?:Map<string,Repair>;
};
type Coverage = NonNullable<CheckResult['coverage']>;
const invalid = (message: string) => new CoreError('INVALID_ARGUMENT', message);

export function normalize(io:CheckPorts['facts'], query: Check,rules:CheckPorts['rules']): Check {
  const { project, cwd: requested, configurationAgents, agentVersions = {} } = query;
  if (!path.isAbsolute(project)) throw invalid('The project must be an absolute directory.');
  let root: string, cwd: string;
  try {
    ({project:root,cwd}=io.resolveScope(project,requested));
  } catch { throw invalid('The project and working directory must be readable, and the working directory must be in the project.'); }
  const extras = [query.evidenceFile, ...query.requiredInstructions ?? [], ...query.generatedTargets ?? [], ...query.sourceSkillRoots ?? [],
    ...Object.values(query.task ?? {}), ...Object.values(agentVersions)];
  if (extras.some(value => value !== undefined && (!value || value.length > 256 || /[\x00-\x1f\x7f]/.test(value)))) {
    throw invalid('Invalid workspace check scope or task selector.');
  }
  if ((configurationAgents && (!configurationAgents.length || new Set(configurationAgents).size !== configurationAgents.length)) ||
      query.rules?.some(rule => !rules.has(rule))) throw invalid('Choose known agents and rules.');
  const selectedFile = query.evidenceFile && scopedPath(root, root, query.evidenceFile);
  if (query.evidenceFile && !selectedFile) throw invalid('The observation file must be inside the selected project.');
  if (query.sourceSkillRoots?.some(value => !scopedPath(root, root, value))) {
    throw invalid('Source Skill roots must be relative paths inside the selected project.');
  }
  return { ...query, project: root, cwd, configurationAgents, agentVersions };
}

type Scan = { harnesses:NonNullable<CheckResult['harnesses']>; roots: Coverage['skillRoots']; documents: Set<string>; navigation: Set<string>; limits: Set<string> };

export function checked(query: Check, ports: CheckPorts, signal?: AbortSignal): CheckResult {
  const { project, cwd = project, agentVersions = {} } = query;
  const checkId = randomUUID();
  const requested = new Set(query.rules ?? ports.rules.keys());
  if (query.candidate && (query.task || query.evidenceFile))
    throw invalid('Runtime observations cannot describe an unapplied revision.');
  const rules=[...ports.rules.values()].filter(rule=>requested.has(rule.id));
  const {agents,views,excluded,readFiles,explore}=ports.facts.observe(query,new Set(rules.map(rule=>rule.input)),signal);
  const findings: Finding[] = [];
  const scan: Scan = { harnesses:[], roots: [], documents: new Set(), navigation: new Set(), limits: new Set() };
  for (const {scope,inputs,harness,documents,navigation,limits,roots} of views) {
    ports.capture?.(inputs,explore);
    scan.harnesses.push(harness);
    for (const file of documents) scan.documents.add(file);
    for (const file of navigation) scan.navigation.add(file);
    for (const reason of limits) scan.limits.add(reason);
    scan.roots.push(...roots);
    if (roots.some(root=>root.status==='partial')) scan.limits.add('A Skill directory could not be listed completely.');
    const selected:Subject[]=[];
    for (const rule of rules) {
      for (const subject of inspectRule(rule,inputs)) {
        if (subject.rule!==rule.id) throw invalid('RuleGroup emitted an undeclared rule.');
        selected.push(subject);
      }
    }
    for (const rule of requested) {
      if (selected.some(item => item.rule === rule) || !ports.rules.has(rule)) continue;
      if (ports.rules.get(rule)!.scope === 'task' && !query.rules?.includes(rule)) continue;
      selected.push({ rule, identity: 'scope', state: 'irrelevant', message: 'The selected scope has no applicable subject.', evidence: [] });
    }
    const causeIds = new Map<string, string>();
    for (const subject of selected) {
      if (signal?.aborted) throw new CoreError('CANCELLED', 'Cancelled');
      const finding = evaluate(scope,subject,ports.rules.get(subject.rule)!);
      if (subject.cause) finding.causedBy = causeIds.get(subject.cause) ?? subject.cause;
      if (ports.rules.get(subject.rule)?.causeSource && !causeIds.has(subject.identity)) {
        causeIds.set(subject.identity, finding.id);
      }
      const edit = subject.edit;
      if (!query.candidate && !query.task && !query.evidenceFile && edit?.file.text !== undefined &&
          !edit.file.linkedTo && !edit.guards.some(guard=>guard.linkedTo) && finding.status === 'issue') {
        finding.repairable = true;
      }
      if (ports.repairs && finding.repairable && edit?.file.text !== undefined) {
        const before = edit.file.text;
        const after = before.slice(0, edit.start) + edit.replacement + before.slice(edit.end);
        const guards:Repair['guards'] = [...new Map(edit.guards.filter(source => source.fingerprint && source.source !== edit.file.source)
          .map(source => [source.source, { path: source.source, sha256: source.fingerprint! }])).values()];
        if (edit.alternative) guards.push({path:edit.alternative.missing,sha256:null,alternative:edit.alternative.replacement});
        ports.repairs.set(finding.id,{
          project, path: edit.file.source, before, after, guards, goal: finding.message.slice(0, 512),
          checkEvidence: { checkId, findingId: finding.id },
        });
      }
      findings.push(finding);
    }
  }
  for (const location of scan.navigation) {
    if (!scan.documents.has(location)) excluded.push({ path: location,
      reason: 'Link target exists. Its contents were outside the workflow dependency scan.' });
  }
  return { outputVersion: 2, kind: 'check', checkId, project, cwd, configurationAgents: agents, agentVersions,
    candidate:query.candidate,assemblySha256:digest(JSON.stringify([ports.assembly(agents),rules.map(rule=>[rule.id,rule.revision])])), harnesses:scan.harnesses,
    factsSha256:digest(JSON.stringify([scan.harnesses.map(h=>h.fingerprint),
      findings.map(f=>[f.id,f.evidence]),excluded,[...scan.limits]])),
    capabilities: agents.map(agent => ({ agent, discovery: true, loadObservation: false, isolatedExecution: false })),
    coverage: { skillRoots: scan.roots, readFiles, documents: [...scan.documents],
      excluded, limits: [...scan.limits] },
    truncated: scan.limits.size > 0, findings,
  };
}

// Recollect facts without registering repairs or saving a second check.
export function verifyCheck(storage:DiagnosisStorage,project:string,reference:{checkId:string;rules:string[]},
    ports:Omit<CheckPorts,'repairs'>,signal?:AbortSignal,candidate?:Check['candidate']) {
  const {query,result}=readCheck(storage,project,reference.checkId);
  const conflict=()=>new CoreError('CHECK_CONFLICT','A required check is incomplete, stale or did not pass.');
  if (!result.coverage || result.truncated || result.cwd!==project || query.task || query.evidenceFile ||
      result.configurationAgents.length!==1 || !reference.rules.length) throw conflict();
  const current=checked(normalize(ports.facts,query,ports.rules),ports,signal);
  const [agent]=result.configurationAgents;
  if (current.truncated || current.assemblySha256!==result.assemblySha256 || current.factsSha256!==result.factsSha256 ||
      current.cwd!==project || current.configurationAgents.length!==1 || current.configurationAgents[0]!==agent ||
      current.candidate?.revision!==result.candidate?.revision || current.candidate?.changeId!==result.candidate?.changeId) throw conflict();
  if (candidate && result.candidate) throw conflict();
  const snapshot=candidate?checked({...query,candidate},ports,signal):current;
  if (snapshot.truncated || !snapshot.coverage) throw conflict();
  const revisions=reference.rules.map(rule=>{
    const revision=ports.rules.get(rule)?.revision;
    const prior=result.findings.filter(f=>f.rule===rule);
    const next=current.findings.filter(f=>f.rule===rule);
    if (!revision || !next.length || next.length!==prior.length ||
        prior.some(f=>f.revision!==revision || f.status!=='passed' || f.agent!==agent) ||
        next.some(f=>f.status!=='passed'||!prior.some(old=>old.id===f.id))) throw conflict();
    const required=snapshot.findings.filter(f=>f.rule===rule);
    if (!required.length || required.some(f=>f.status!=='passed'||f.revision!==revision||f.agent!==agent)) throw conflict();
    return {rule,revision};
  });
  // Bind the exact evidence files to the isolated target, not just the working tree.
  const materials=new Map<string,string>();
  for (const row of snapshot.findings.filter(f=>reference.rules.includes(f.rule))) {
    for (const part of row.evidence) {
      if (!part.fingerprint) continue;
      const name=path.relative(project,path.resolve(project,part.source)).split(path.sep).join('/');
      if (!name || name.startsWith('../') || materials.has(name) && materials.get(name)!==part.fingerprint) throw conflict();
      materials.set(name,part.fingerprint);
    }
  }
  if (materials.size>64) throw conflict();
  return {project,agent,candidate:snapshot.candidate,agentVersion:current.agentVersions[agent],
    binding:{materials:Array.from(materials,([path,sha256])=>({path,sha256})),reference:{checkId:reference.checkId,rules:[...reference.rules]},revisions,
      factsSha256:snapshot.factsSha256,assemblySha256:current.assemblySha256}};
}

export function checkWorkspace(transaction: DiagnosisStorage, request: Check | Recheck, ports: CheckPorts, signal?: AbortSignal): CheckResult {
  if (request.action === 'check') {
    const query = normalize(ports.facts, request,ports.rules);
    transaction.files.assertDataOutside(query.project, 'workspaces');
    const result = checked(query, ports, signal);
    return saveCheck(transaction, { ...query, configurationAgents: result.configurationAgents }, result, signal);
  }
  const past = readCheck(transaction, request.project,request.checkId);
  const originals = request.findingId ? past.result.findings.filter(item => item.id === request.findingId) : past.result.findings;
  if (request.findingId && !originals.length) throw new CoreError('FINDING_NOT_FOUND', 'Finding does not belong to the selected check.');
  let query: Check | undefined;
  try { query = normalize(ports.facts, past.query,ports.rules); }
  catch (error) { if (!(error instanceof CoreError && error.code === 'INVALID_ARGUMENT')) throw error; }
  if (!query || query.project !== past.query.project || query.cwd !== past.query.cwd) {
    return saveCheck(transaction, past.query, { ...past.result, checkId: randomUUID(), previousCheckId: request.checkId,
      truncated: true, coverage: undefined,incomparable:['SCOPE_CHANGED'],
      changes: { new: 0, resolved: 0, removed: 0, open: 0, unmatched: originals.filter(actionable).length },
      findings: originals.map(prior => ({ ...prior, previousStatus: prior.status, repairable: undefined, status: 'unconfirmed',
        correspondence: 'scope_changed', message: 'The original workspace scope changed.' })),
    }, signal, Boolean(request.findingId));
  }
  const next = checked(query, ports, signal);
  const drift=[
    ...next.assemblySha256!==past.result.assemblySha256?['ASSEMBLY_CHANGED']:[],
    ...next.configurationAgents.filter(agent=>next.agentVersions[agent]!==past.result.agentVersions[agent]).map(agent=>'AGENT_VERSION_CHANGED/'+agent),
  ];
  if(drift.length)next.incomparable=drift;
  const byId = new Map(next.findings.map(item => [item.id, item]));
  const family = (item: Finding) => JSON.stringify([item.agent, item.rule, item.subject.slice(0, item.subject.lastIndexOf('/'))]);
  const filesFor = (item: Finding) => JSON.stringify([item.agent, item.rule, item.subject.split('#')[0]]);
  const familyCounts = (items: Finding[]) => {
    const counts = new Map<string, number>();
    for (const item of items) {
      const key = family(item);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  };
  const before = familyCounts(past.result.findings);
  const after = familyCounts(next.findings);
  const freshSources = new Set(next.findings.filter(item => item.subject !== 'scope').map(filesFor));
  const result = originals.map((prior): Finding => {
    const match = byId.get(prior.id);
    byId.delete(prior.id);
    if (ports.rules.get(prior.rule)?.revision !== prior.revision) {
      return { ...prior, previousStatus: prior.status, repairable: undefined, status: 'unconfirmed', correspondence: 'revision_changed', message: 'The original rule revision changed.' };
    }
    if(drift.length)return {...prior,previousStatus:prior.status,repairable:undefined,status:'unconfirmed',correspondence:'scope_changed',message:'The original check conditions changed.'};
    if (match) {
      const key = family(prior);
      if (before.get(key) === after.get(key)) {
        return { ...match, previousStatus: prior.status, correspondence: 'matched' };
      }
      return { ...prior, previousStatus: prior.status, repairable: undefined, status: 'unconfirmed', correspondence: 'unmatched',
        message: 'The reference set changed. The original subject cannot be identified by its position alone.' };
    }
    return { ...prior, previousStatus: prior.status, repairable: undefined, status: 'unconfirmed',
      correspondence: freshSources.has(filesFor(prior)) || next.truncated ? 'unmatched' : 'removed',
      message: 'The original subject could not be matched to fresh evidence.',
    };
  });
  if (!request.findingId) for (const item of byId.values()) result.push({ ...item, correspondence: 'new' });
  const changes = { new: 0, resolved: 0, removed: 0, open: 0, unmatched: 0 };
  for (const finding of result) {
    const priorNeedsAttention = finding.previousStatus === 'issue' || finding.previousStatus === 'unconfirmed';
    if (finding.correspondence === 'new' && actionable(finding)) changes.new++;
    else if (finding.correspondence === 'matched') {
      if (actionable(finding)) changes.open++;
      else if (priorNeedsAttention && finding.status === 'passed') changes.resolved++;
    } else if (priorNeedsAttention) {
      if (finding.correspondence === 'removed') changes.removed++;
      else changes.unmatched++;
    }
  }
  return saveCheck(transaction, query, { ...next, previousCheckId: request.checkId, findings: result, changes }, signal, Boolean(request.findingId));
}
