import { isSkillEvaluation } from '../generated/validate-records.js';
import type {EvaluationFiles} from '../storage.js';
import type {EvaluationStorage} from '../storage.js';
import {settings} from '@wombat/runtime';
import {lookup,remember} from '@wombat/workspace';
import {digest, fingerprint, recordOperation as operation, type Authorize, within} from '@wombat/runtime';
import { collectFiles, safeFile, object, scanDocument, scopedPath, type StaticWorkspaceAgent } from '@wombat/workspace';
import {
  CoreError, type Command, type EvaluationCase, type SkillCaseResult,
  type SkillDiscoveryResult, type SkillEvaluation,
} from '../contracts.js';
import path from 'node:path';
import { JSON_SCHEMA, load } from 'js-yaml';
import type {NativeSkill} from '@wombat/runtime';
import type { SkillObservation } from '../ports/execution.js';

type EvaluationRequest = Extract<Command, { action: 'skill_evaluate' }>;
type Candidate = { additionalFiles?:{path:string;before:string|null;after:string|null}[];project: string; target: string; baseline: string | null; candidate: string;
  dependencies: { path: string; sha256: string | null }[] };
import type {SkillProbeFactory,SkillSide} from '../trial/skill-port.js';
type Side = SkillSide & { discovery: SkillDiscoveryResult; skill?: NativeSkill };

const portable = (file: string) => file.split(path.sep).join('/');
const invalid = (message: string) => new CoreError('INVALID_ARGUMENT', message);

function manifest(contents: string): { metadata: Record<string, unknown>; body: string } {
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(contents);
  if (!match) throw invalid('The Skill requires a YAML frontmatter block.');
  let fields: unknown;
  try { fields = load(match[1], { schema: JSON_SCHEMA }); }
  catch { throw invalid('The Skill frontmatter is invalid.'); }
  if (!object(fields)) throw invalid('The Skill frontmatter must contain named fields.');
  return { metadata: fields, body: contents.slice(match[0].length) };
}

function sameDescriptionScope(before: string | null, after: string): boolean {
  if (before === null) return false;
  const a = manifest(before), b = manifest(after);
  const { description: previous, ...original } = a.metadata;
  const { description: current, ...candidate } = b.metadata;
  return previous !== current && a.body === b.body && JSON.stringify(original) === JSON.stringify(candidate);
}

function snapshot(directories:readonly string[],io:EvaluationFiles, spec: Candidate, inputs: string[], signal?: AbortSignal, archived?:EvaluationCase): Map<string, string> {
  const selected = new Set(inputs);
  for (const dependency of spec.dependencies) {
    if (dependency.sha256 !== null) selected.add(portable(path.relative(spec.project, dependency.path)));
  }
  if (selected.size > 32) throw new CoreError('RESOURCE_LIMIT', 'The Skill snapshot exceeds 32 files.');
  let bytes = 0;
  const files = new Map<string, string>();
  for (const name of selected) {
    if (signal?.aborted) throw new CoreError('CANCELLED', 'Skill verification was cancelled.');
    if (name === portable(spec.target)) throw invalid('The candidate revision already provides the target Skill.');
    safeFile(name,directories);
    const target = scopedPath(spec.project, spec.project, name);
    if (!target) throw invalid('A Skill snapshot file escapes the workspace.');
    const pinned=archived?.inputs.find(i=>i.path===name);
    if (archived && !pinned) throw invalid('Missing frozen Skill input.');
    const source=pinned && archived ? path.join(io.open(spec.project).root,'artifacts','snapshots',archived.revision,pinned.sha256) : target;
    const { text } = io.readRegular(source, 128 * 1024);
    if (pinned && digest(text)!==pinned.sha256) throw new CoreError('INVALID_RECORD','Damaged Skill input.');
    const guard = spec.dependencies.find(dependency => dependency.path === target);
    if (guard && guard.sha256 !== digest(text)) throw new CoreError('CHANGE_CONFLICT', 'A Skill dependency changed before the snapshot was read.');
    bytes += Buffer.byteLength(text);
    if (bytes > 512 * 1024) throw new CoreError('RESOURCE_LIMIT', 'The selected Skill snapshot is too large.');
    files.set(name, text);
  }
  return files;
}

function makeSide(io:EvaluationFiles, sandbox:ReturnType<SkillProbeFactory>, label: string, project: string, agent: EvaluationRequest['agent'], target: string,
  frozen: Map<string, string>, content: string | null, staticAgent: StaticWorkspaceAgent): Side {
  const contents=new Map(frozen);
  if (content!==null) {
    if (contents.has(target)) throw invalid('The Skill target overlaps another input.');
    contents.set(target,content);
  }
  const side=sandbox.side(label,contents);
  const {root}=side;

  const scope = { agent, project: root, cwd: root };
  const inventory = collectFiles(io, root);
  const { facts, sources, roots } = staticAgent.skills(inventory, scope, []);
  const file = path.join(root, target);
  const targetSubject = facts.find(subject => subject.evidence[0]?.source === file);
  const expectedName = path.basename(path.dirname(file));
  const relatedPaths = new Set<string>();
  for (const source of sources) {
    if (source.source === file || !source.text) continue;
    if (path.basename(path.dirname(source.source)) === expectedName) relatedPaths.add(portable(path.relative(root, source.source)));
    else {
      try {
        if (manifest(source.text).metadata.name === expectedName) relatedPaths.add(portable(path.relative(root, source.source)));
      } catch { /* The Check parser reports invalid manifests separately. */ }
    }
  }
  let state: SkillDiscoveryResult['static'] = content === null ? 'absent' :
    targetSubject?.state === 'present' ? 'present' : 'unconfirmed';
  let reason: string | undefined;
  if (staticAgent.skillConflict(agent,target,relatedPaths)) {
    state = 'unconfirmed';
    reason = 'Another visible Skill has the same name.';
  } else if (roots.some(item => item.status === 'partial' || item.status === 'unconfirmed')) {
    state = 'unconfirmed';
    reason = 'Static Skill discovery did not cover the complete selected snapshot.';
  } else if (state === 'unconfirmed') {
    reason = targetSubject?.detail ?? 'The target did not have a valid agent-native manifest.';
  }
  if (content !== null) {
    const parsed = scanDocument({ source: file, state: 'present', detail: 'Frozen Skill candidate.', text: content });
    for (const link of parsed.links) {
      if (!link.dependency || link.conditional) continue;
      let linked: string | undefined;
      try { linked = scopedPath(root, path.dirname(file), decodeURIComponent(link.target.split('#')[0])); }
      catch { /* An invalid encoding cannot identify a local dependency. */ }
      if (!linked || inventory.reference(linked).state !== 'present') {
        state = 'unconfirmed';
        reason = 'A required local Skill reference is missing from the selected snapshot.';
      }
    }
  }
  if (within(project, root)) throw invalid('The evaluation workspace must be isolated from the original project.');
  return { ...side, discovery: { static: state, native: 'unconfirmed', sha256: content === null ? null : digest(content),
    relatedPaths: [...relatedPaths].slice(0, 32), ...(reason ? { reason } : {}) } };
}

async function nativeDiscovery(side: Side, target: string, signal: AbortSignal): Promise<void> {
  try {
    const native = await side.list(signal);
    const anchoredPath = path.join(side.root, target);
    const name = path.basename(path.dirname(anchoredPath));
    const matches = native.skills.filter(item => item.path === anchoredPath);
    const shadowed = native.skills.filter(item => item.enabled && item.name === name && item.path !== anchoredPath);
    const supported = !native.parseErrors && !shadowed.length && matches.length <= 1;
    if (supported && matches[0]?.enabled && matches[0].name === name && side.discovery.static === 'present') {
      side.skill = matches[0];
      side.discovery.native = 'present';
    } else if (supported && !matches.length && side.discovery.static !== 'unconfirmed') {
      side.discovery.native = 'absent';
    } else {
      side.discovery.reason ??= 'The agent did not uniquely confirm the expected Skill discovery.';
      for (const item of shadowed) {
        if (side.discovery.relatedPaths.length >= 32) break;
        if (within(side.root, item.path)) side.discovery.relatedPaths.push(portable(path.relative(side.root, item.path)));
      }
    }
  } catch (error) {
    if (signal.aborted || !(error instanceof CoreError)) throw error;
    side.discovery.reason ??= error.code;
  }
}

function classify(kind: 'positive' | 'negative' | 'explicit', observation: SkillObservation): SkillCaseResult {
  const outcome = observation.evidence === 'native_read' ?
    kind === 'explicit' ? 'explicit_load' : kind === 'positive' ? 'correct_trigger' : 'false_trigger' :
    observation.evidence === 'complete_observation' && kind !== 'explicit' ?
      kind === 'positive' ? 'missed_trigger' : 'correct_non_trigger' : 'unconfirmed';
  return { outcome, ...observation };
}

export async function evaluateSkill(transaction: EvaluationStorage, request: EvaluationRequest, spec: Candidate, staticAgent: StaticWorkspaceAgent,
  openSkill:SkillProbeFactory,nativeAgent: boolean, callerSignal?: AbortSignal,single = false,archived?:EvaluationCase,authorize?:Authorize,
  operationId?:string,reserve?:()=>void,trialTimeoutMs?:number,onTimeout?:(result:SkillEvaluation,cursor:number)=>void): Promise<SkillEvaluation> {
  const target = portable(spec.target);
  if (!staticAgent.directories(request.agent).some(root => target.startsWith(root + '/'))) {
    throw invalid('The candidate is not in the selected agent’s native Skill layout.');
  }
  const cases = request.cases ?? [];
  if (new Set(cases.map(item => item.id)).size !== cases.length || cases.some(item => !item.id.trim() || !item.prompt.trim())) {
    throw invalid('Supply distinct nonempty case IDs and prompts.');
  }
  const natural = cases.filter(item => item.kind !== 'explicit');
  if (new Set(natural.map(item => digest(item.prompt.trim()))).size !== natural.length) {
    throw invalid('Use distinct prompts for natural activation and holdout cases.');
  }
  if (cases.length && (!request.model?.trim() || /[\x00-\x1f\x7f]/.test(request.model))) {
    throw invalid('Choose the fixed model for this Skill evaluation.');
  }
  if (request.descriptionOnly && (spec.additionalFiles?.length || !sameDescriptionScope(spec.baseline, spec.candidate))) {
    throw invalid('Description-only evaluation requires an existing Skill and a change limited to its description.');
  }

  const ws=transaction.files.open(spec.project);
  const frozen = snapshot(staticAgent.directories(request.agent),transaction.files, spec, request.files ?? [], callerSignal, archived);
  function sideFiles(baseline:boolean) {
    const files=new Map(frozen);
    for (const item of spec.additionalFiles??[]) {
      if (!staticAgent.matchesLayout(request.agent,item.path) || [...files.keys()].some(key=>key.toLowerCase()===item.path.toLowerCase()))
        throw invalid('The additional file conflicts with the native layout or a task input.');
      const text=baseline?item.before:item.after;
      if (text!==null) files.set(item.path,text);
    }
    return files;
  }
  if (cases.length && nativeAgent) authorize?.({effects:['model','execute'],project:spec.project,operation:'skill.evaluate',
    bindings:{models:[request.model],sessions:cases.length*2},details:{
    request,target,inputs:Array.from(frozen,([path,text])=>({path,sha256:digest(text)})),
    sessions:cases.length*2,timeoutMs:request.timeoutMs??120000,permissions:'isolated Skill activation probes',
  }});
  const op=operation('suite.skill',operationId,{request,single,spec,caseRevision:archived?.revision,
    inputs:Array.from(frozen,([name,text])=>[name,digest(text)])});
  const prior=op && transaction(ws,db=>{
    const ref=lookup(db,op);
    if (!ref) return;
    const row=db.read('skill',ref.id);
    const cursor=db.read('skill.cursor',ref.id);
    const result=row?.value;
    if (!row || !cursor || cursor.version!==row.version || !isSkillEvaluation(result) ||
        result.kind!=='skill_evaluation' || result.evaluationId!==ref.id || result.project!==spec.project ||
        result.reportPath!==path.join(ws.root,'reports','skill-'+ref.id+'.json') ||
        typeof cursor.value!=='number'||!Number.isInteger(cursor.value)||cursor.value<0||
        cursor.value>2*cases.length || result.cases.length<Math.ceil(cursor.value/2) ||
        result.cases.length>Math.floor(cursor.value/2)+1 || result.completed && cursor.value!==2*cases.length)
      throw new CoreError('INVALID_RECORD','Invalid Skill checkpoint.');
    return {result,version:row.version,position:cursor.value};
  });
  if (prior?.result.completed) return prior.result;
  const evaluationId=prior?.result.evaluationId??transaction.files.workspaceRecordId(spec.project);
  const reportPath=path.join(ws.root,'reports','skill-'+evaluationId+'.json');
  const sandbox = openSkill(transaction.files.skillSandbox,request.agent,reserve,trialTimeoutMs);
  const deadline = AbortSignal.timeout(request.timeoutMs ?? 120000);
  const signal = callerSignal ? AbortSignal.any([callerSignal, deadline]) : deadline;
  try {
    const baseline = makeSide(transaction.files, sandbox, 'baseline', spec.project, request.agent, target, sideFiles(true), spec.baseline, staticAgent);
    const candidate = makeSide(transaction.files, sandbox, 'candidate', spec.project, request.agent, target, sideFiles(false), spec.candidate, staticAgent);
    let agentVersion: string | undefined;
    if (nativeAgent) {
      try {
        const version=await baseline.version(signal);
        if(!version||version!==await candidate.version(signal))
          throw new CoreError('CHANGE_CONFLICT','Both Skill snapshots must use the same host version.');
        agentVersion = version;
        await nativeDiscovery(baseline, target, signal);
        await nativeDiscovery(candidate, target, signal);
      } catch (error) {
        if (callerSignal?.aborted || !(error instanceof CoreError)||error.code==='CHANGE_CONFLICT') throw error;
        baseline.discovery.reason ??= deadline.aborted ? 'Evaluation deadline exceeded.' : error.code;
        candidate.discovery.reason ??= baseline.discovery.reason;
      }
    } else {
      baseline.discovery.reason ??= 'Native runtime discovery is unavailable for this agent.';
      candidate.discovery.reason ??= 'Native runtime discovery is unavailable for this agent.';
    }
    const result: SkillEvaluation = { kind: 'skill_evaluation',project:spec.project, evaluationId, changeId: request.changeId, revision: request.revision,
      agent: request.agent, ...(agentVersion ? { agentVersion } : {}), ...(request.model ? { model: request.model,...settings(request) } : {}),
      reportPath, target, staticOnly: cases.length === 0 || !agentVersion ||
        [baseline, candidate].every(side => side.discovery.native === 'unconfirmed'),
      descriptionOnly: request.descriptionOnly ?? false,
      inputs: Array.from(frozen, ([name, text]) => ({ path: name, sha256: digest(text) })),
      baseline: baseline.discovery, candidate: candidate.discovery, cases: [] };
    if (prior) {
      const {cases:observed,timeouts,...identity}=prior.result;
      if (fingerprint({...identity,cases:[]})!==fingerprint(result))
        throw new CoreError('CHANGE_CONFLICT','Skill discovery or the agent changed during recovery.');
      result.cases=observed;
      if (timeouts) result.timeouts=timeouts;
    }
    let version=prior?.version??0;
    // Cursor counts completed sides, including inconclusive observations.
    // A pending placeholder is never treated as a negative trigger result.
    let position=prior?.position??0;
    const persist=()=>{
      version=transaction(ws,db=>{
        if (op) {
          if (!version) remember(db,op,{id:evaluationId});
          db.save('skill.cursor',evaluationId,position,version);
        }
        return db.save('skill',evaluationId,result,version);
      });
      transaction.files.saveSkillReport(evaluationId,JSON.stringify(result));
    };
    if (!prior) persist();
    for (const [index,task] of cases.entries()) {
      if (position>=2*index+2) continue;
      if (callerSignal?.aborted) throw new CoreError('CANCELLED', 'Skill verification was cancelled.');
      const observe = async (side: Side, text: string | null): Promise<SkillCaseResult> => {
        let observation: SkillObservation;
        if (deadline.aborted || !agentVersion || !nativeAgent || side.discovery.native === 'unconfirmed') {
          observation = { evidence: 'unavailable', reason: deadline.aborted ? 'Evaluation deadline exceeded.' :
            side.discovery.reason ?? 'Native trigger observation is unavailable.' };
        } else {
          try { observation = await side.observe(request.model!, side.skill, text, task, signal,settings(request)); }
          catch (error) {
            if (callerSignal?.aborted || !(error instanceof CoreError) ||
                ['SESSION_LIMIT','WORKSPACE_BUSY','CHANGE_CONFLICT','INVALID_RECORD','CANCELLED'].includes(error.code)) throw error;
            observation = { evidence: 'unavailable', reason: deadline.aborted ? 'Evaluation deadline exceeded.' : error.code };
          }
        }
        if (onTimeout && observation.reason==='EVALUATION_TIMEOUT') {
          (result.timeouts??=[]).push({id:task.id,side:side===baseline?'baseline':'candidate',
            usage:observation.usage??{status:'unavailable'}});
          persist(); // Keep the cursor on this side until a probe finishes.
          onTimeout(result,position);
          throw new CoreError('EVALUATION_TIMEOUT','Skill probe timed out.');
        }
        return classify(task.kind, observation);
      };
      const pending = classify(task.kind, { evidence: 'unavailable', reason: 'The variant has not completed.' });
      const pair = result.cases[index] ?? { id: task.id, prompt:task.prompt, promptSha256: digest(task.prompt), kind: task.kind, ...(task.split ? { split: task.split } : {}),
        baseline: pending, candidate: pending };
      if (!result.cases[index]) {
        result.cases.push(pair);
        persist();
      }
      if (position===2*index) {
        pair.baseline = await observe(baseline, spec.baseline);
        position++;
        persist();
      }
      if (callerSignal?.aborted) throw new CoreError('CANCELLED','Skill verification was cancelled.');
      pair.candidate = single ? pair.baseline : await observe(candidate, spec.candidate);
      position++;
      persist();
    }
    result.stats=skillStats(result.cases);
    result.completed=true;
    persist();
    return result;
  } finally { sandbox.close(); }
}


export function skillStats(cases:SkillEvaluation['cases']):NonNullable<SkillEvaluation['stats']> {
  const stats:NonNullable<SkillEvaluation['stats']>=[];
  for (const split of ['development','holdout'] as const) {
    for (const side of ['baseline','candidate'] as const) {
      const outcomes=cases.filter(c=>(c.split??'development')===split).map(c=>c[side].outcome);
      const count=(value:string)=>outcomes.filter(o=>o===value).length;
      stats.push({split,side,hits:count('correct_trigger'),misses:count('missed_trigger'),falseTriggers:count('false_trigger'),
        correctNegatives:count('correct_non_trigger'),explicitLoads:count('explicit_load'),unconfirmed:count('unconfirmed')});
    }
  }
  return stats;
}
