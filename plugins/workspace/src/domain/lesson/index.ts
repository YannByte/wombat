import type { AssetFiles } from '../workspace-target.js';
import type { WorkspaceStorage } from '../workspace-target.js';
import { inspectTarget, correctionText, safeFile, sourceIdentity, validateCriterion } from '../../services/snapshot.js';
import { archivedRevision } from '../change/index.js';
import { fingerprint, digest, recordOperation as operation, type Authorize } from '@wombat/runtime';
import {
  CoreError, type Command, type EvaluationComparison, type EvaluationPlan, type LessonResult,
  type LessonRevision, type LessonUse, type ReflectionResult,
} from '@wombat/protocol/contracts';
import path from 'node:path';
import { delta, supportedComponent, type Evidence, type Trial } from './attribution.js';
import { append, find, invalid, journal, result, unavailable, type Draft, type Reference } from './store.js';

export { attribute } from './attribution.js';
export type { Evidence } from './attribution.js';
type Request = Extract<Command, { action: `lesson_${string}` }>;
type Scope = Pick<LessonRevision, 'project' | 'target' | 'agent' | 'taskKey'>;
type Resolved = { item: LessonRevision; text: string; binding?: Pick<EvaluationPlan, 'model' | 'agentVersion' | 'isolation'> };
type Requirement = Pick<LessonRevision,'verification'|'reflectionId'|'holdout'>;
export type LessonEvidence = {
  trials:ReadonlyMap<string,Omit<Evidence,'edit'>|CoreError>;
  reflections:ReadonlyMap<string,ReflectionResult|CoreError>;
  comparisons:ReadonlyMap<string,EvaluationComparison[]|CoreError>;
};

function verified<T>(values:ReadonlyMap<string,T|CoreError>,key:string):T {
  const value=values.get(key);
  if (value instanceof CoreError) throw value;
  if (value===undefined) throw new CoreError('WORKSPACE_BUSY','Lesson references changed during verification.');
  return value;
}

function trial(transaction: WorkspaceStorage, proof:LessonEvidence,reference:Trial):Evidence {
  const observed=verified(proof.trials,fingerprint(reference));
  return {...observed,edit:archivedRevision(transaction, observed.changeId,observed.revision)};
}

function correction(io:AssetFiles, project:string,selected:{path:string;line?:number}) {
  const source=sourceIdentity(io, {source:selected},project)!;
  correctionText(io, project,source);
  return source;
}

// Read only the requested references. The second journal read below binds the
// returned evidence to the current revisions before any decision is persisted.
export function lessonRequirements(transaction: WorkspaceStorage, request:Request|Scope,refs:Reference[]=[],frozen=false):Requirement[] {
  if ('action' in request) {
    if (request.action==='lesson_suspend') return [];
    if (request.action==='lesson_propose') return [{
      verification:'verification' in request?request.verification:undefined,reflectionId:request.reflectionId,
    }];
  }
  const draft='lesson' in request && request.lesson.revision &&
    (request.action==='lesson_review'||request.action==='lesson_confirm')
    ? {lessonId:request.lesson.lessonId,revision:request.lesson.revision}:undefined;
  return journal(transaction, request.project,(items,project)=>{
    const selected=items.filter(item=>{
      if (!('action' in request)) return refs.some(ref=>same(item,ref)) && matches(item,{...request,project});
      if (request.action==='lesson_query') return item.status==='confirmed' && matches(item,{...request,project});
      return 'lesson' in request && item.lessonId===request.lesson.lessonId &&
        (!request.lesson.revision || request.lesson.revision===item.revision);
    });
    const needed:Requirement[]=selected.map(({verification,reflectionId,holdout})=>({verification,reflectionId,holdout}));
    if ('action' in request && request.action==='lesson_holdout' && selected.length)
      needed.push({holdout:{control:request.control,treatment:request.treatment}});
    return needed;
  },frozen?refs:[],draft);
}

const same = (a: Reference, b: Reference) => a.lessonId === b.lessonId && a.revision === b.revision;
const matches = (item: Scope, scope: Scope) => item.project === scope.project && item.agent === scope.agent &&
  item.target === scope.target && item.taskKey === scope.taskKey;
const clean = (value: string) => value.trim() === value && value.length > 0 && !/[\x00-\x1f\x7f]/.test(value);

function dependency(io:AssetFiles, project: string, name: string) {
  return digest(io.readRegularBytes(path.join(project, safeFile(name,io.layout.directories)), 1024 * 1024).bytes);
}

function checkTrial(item: LessonRevision, evidence: Evidence) {
  const { plan, edit } = evidence;
  if (plan.project !== item.project || edit.project !== item.project || plan.target !== item.target || plan.agent !== item.agent ||
      (plan.taskKey && plan.taskKey !== item.taskKey) || (edit.phase && edit.phase !== 'applied')) {
    throw unavailable('The supporting trial is outside the requested scope or its change was undone.');
  }
}

function resolve(transaction: WorkspaceStorage, item: LessonRevision, proof: LessonEvidence): Resolved {
  // Check that the destination is safe. Evidence belongs to the archived revision, even after later edits.
  inspectTarget(transaction.files, item.project, item.target);
  if (item.criterion) validateCriterion(item.criterion, item.target);
  if (item.reflectionId) verified(proof.reflections,item.reflectionId);
  for (const entry of item.dependencies) {
    if (dependency(transaction.files, item.project, entry.path) !== entry.sha256) throw unavailable('A lesson dependency changed.');
  }
  if (item.basis === 'convention' && item.source) {
    if (correction(transaction.files, item.project, item.source).sha256 !== item.source.sha256) throw unavailable('The correction source changed.');
    return { item, text: item.practice };
  }
  if (!item.component || !item.verification || !item.criterionId) throw unavailable('No isolated improvement supports this proposal.');
  const evidence = trial(transaction, proof,item.verification);
  checkTrial(item, evidence);
  const component = supportedComponent(evidence, item.criterionId);
  if (!component || JSON.stringify(component) !== JSON.stringify(item.component)) {
    throw unavailable('The verified component changed.');
  }
  if (evidence.plan.source && dependency(transaction.files, item.project, evidence.plan.source.path) !== evidence.plan.source.sha256) {
    throw unavailable('The original source changed.');
  }
  const text = evidence.edit.after.split(/\r?\n/)[component.line - 1];
  if (!text || digest(text) !== component.sha256 || Buffer.byteLength(text) > 4096) throw unavailable('The component cannot be read safely.');
  if (item.basis === 'holdout') {
    if (!item.holdout || !item.previous) throw unavailable('The holdout references are incomplete.');
    const { control, treatment } = item.holdout;
    const left = trial(transaction, proof,control), right = trial(transaction, proof,treatment);
    checkTrial(item, left);
    checkTrial(item, right);
    if (!verified(proof.comparisons,fingerprint({control,treatment})).some(row => row.mandatory!==false && row.outcome === 'improved' && row.criterionId === item.criterionId)) {
      throw unavailable('The holdout can no longer be verified.');
    }
  }
  return { item, text, binding: evidence.plan };
}

function active(transaction: WorkspaceStorage, item: LessonRevision, proof: LessonEvidence, frozen = false, onUnavailable?: (code: string) => void): Resolved | undefined {
  if (item.status !== 'confirmed' && !(frozen && item.status === 'superseded')) return;
  try { return resolve(transaction, item, proof); }
  catch (error) {
    if (!(error instanceof CoreError)) throw error;
    if (error.code === 'WORKSPACE_BUSY') throw error;
    onUnavailable?.(error.code);
    return;
  }
}

function propose(transaction: WorkspaceStorage, request: Extract<Request, { action: 'lesson_propose' }>, project: string,
  items: LessonRevision[], proof: LessonEvidence, reservedId?:string) {
  const { taskKey, agent, target, topic, practice, invalidWhen, counterexample, previous, criterion } = request;
  if (![taskKey, topic, practice, invalidWhen, counterexample].every(clean)) throw invalid('Supply precise lesson conditions and a practice.');
  inspectTarget(transaction.files, project, target);
  if (criterion) validateCriterion(criterion, target);
  const dependencies = [...new Set(request.dependencies ?? [])].map(name => ({
    path: name, sha256: dependency(transaction.files, project, name),
  }));
  const draft: Draft = { project, target, agent, taskKey, topic, practice, invalidWhen, counterexample,
    previous, criterion, dependencies, basis: 'source' in request ? 'convention' : 'observation' };
  if ('source' in request) {
    draft.source = correction(transaction.files, project, request.source);
  } else {
    draft.verification = request.verification;
    draft.criterionId = request.criterionId;
    const evidence = trial(transaction, proof,request.verification);
    if (!matches(draft, {
      project: evidence.plan.project, target: evidence.plan.target, agent: evidence.plan.agent, taskKey: evidence.plan.taskKey ?? taskKey,
    })) throw invalid('The trial does not support this lesson scope.');
    draft.component = supportedComponent(evidence, request.criterionId);
    if (!draft.component) return { ...result(project), gap: 'NO_ISOLATED_IMPROVEMENT' };
  }
  if (request.reflectionId) {
    const report = verified(proof.reflections,request.reflectionId);
    const citedTrial = draft.verification;
    const cited = citedTrial ? [report.attribution, ...(report.alternatives ?? [])].some(value =>
      value?.candidate.evaluationId === citedTrial.evaluationId && value.candidate.runId === citedTrial.runId &&
      value.candidate.trialId === citedTrial.trialId && value.candidate.assessmentId===citedTrial.assessmentId) : JSON.stringify(draft.source) === JSON.stringify(report.source);
    if (report.project !== project || report.agent !== agent || !cited) throw invalid('The reflection has different evidence.');
    draft.reflectionId = request.reflectionId;
  }
  return result(project, [append(items, draft, reservedId)]);
}

function holdout(transaction: WorkspaceStorage, item: LessonRevision, items: LessonRevision[], request: Extract<Request, { action: 'lesson_holdout' }>,
  proof: LessonEvidence): LessonResult {
  const { control, treatment } = request;
  const output = result(item.project);
  const resolved = active(transaction, item, proof);
  if (!resolved || !item.verification || !item.component) return { ...output, gap: 'VERIFIED_COMPONENT_REQUIRED' };
  const left = trial(transaction, proof,control), right = trial(transaction, proof,treatment);
  checkTrial(item, left);
  checkTrial(item, right);
  const original = trial(transaction, proof,item.verification);
  const comparisons = verified(proof.comparisons,fingerprint({control,treatment}));
  if (right.plan.agentVersion !== original.plan.agentVersion || right.plan.isolation !== original.plan.isolation ||
      right.plan.model !== original.plan.model) throw invalid('A holdout requires the original provider, agent and model.');
  const objective = (plan: EvaluationPlan) => {
    const rule = plan.criteria.find(row => row.id === item.criterionId);
    if (!rule) return;
    if (rule.kind === 'command') return [rule.purpose, rule.kind, rule.command];
    return [rule.purpose, rule.kind, rule.path, rule.kind === 'content' ? rule.rubric : rule.expectedSha256];
  };
  if (JSON.stringify(objective(original.plan)) !== JSON.stringify(objective(right.plan))) {
    throw invalid('The holdout must preserve the independently verified objective.');
  }
  const uses = right.plan.lessonUses ?? [];
  const fresh = right.plan.inputs.some(input => original.plan.inputs.some(previous =>
    previous.path === input.path && previous.sha256 !== input.sha256) &&
    !original.plan.inputs.some(previous => previous.sha256 === input.sha256));
  if (!fresh || right.plan.taskKey !== item.taskKey || left.plan.lessons?.length ||
      right.plan.lessons?.length !== 1 || !same(right.plan.lessons[0], item) ||
      left.plan.createdAt <= original.plan.createdAt || right.plan.createdAt <= original.plan.createdAt) throw invalid('Select independent holdout material with and without this lesson.');
  output.comparisons = comparisons;
  const { added, removed } = delta(left.edit.after, right.edit.after);
  if (left.edit.after === right.edit.after) return { ...output, impact: 'none' };
  if (added.length !== 1 || removed.length || added[0].sha256 !== item.component.sha256 ||
      !uses.some(use => same(use, item) && use.effect === 'component')) {
    return { ...output, impact: 'proposal_only', gap: 'COMPONENT_NOT_ISOLATED' };
  }
  if (comparisons.some(row => row.mandatory!==false && row.outcome === 'regressed')) return { ...output, impact: 'regressed' };
  if (comparisons.some(row => row.mandatory!==false && row.outcome === 'unconfirmed')) return { ...output, impact: 'unconfirmed' };
  if (!comparisons.some(row => row.mandatory!==false && row.outcome === 'improved' && row.criterionId === item.criterionId) ||
      right.trial.criteria.some(row => row.mandatory!==false && row.status !== 'pass')) return { ...output, impact: 'proposal_only' };
  const { lessonId, revision, status, reason, ...draft } = item;
  output.impact = 'improved';
  output.lessons.push(append(items, { ...draft, previous: { lessonId, revision }, basis: 'holdout', holdout: { control, treatment } }));
  return output;
}

export function lessonAction(transaction: WorkspaceStorage, request: Request, proof: LessonEvidence, authorize:Authorize): LessonResult {
  const op=request.action==='lesson_propose'?operation('lesson.propose',request.operationId,request):undefined;
  return journal(transaction, request.project, (items, project, registration) => {
    if (request.action === 'lesson_propose') {
      if (registration.prior) return result(project,[find(items,registration.prior)]);
      const output=propose(transaction, request,project,items,proof,registration.id);
      if (op) registration.result=output.lessons[0];
      return output;
    }
    if (request.action==='lesson_list') return {...result(project),catalog:items.map(
      ({lessonId,revision,topic,status,basis})=>({lessonId,revision,topic,status,basis}))};
    if (request.action === 'lesson_query') {
      const matchesScope = items.filter(item => matches(item, { ...request, project }) && active(transaction, item, proof));
      const topics = new Set(matchesScope.map(item => item.topic));
      const conflicts = [...topics].filter(topic => new Set(matchesScope.filter(item => item.topic === topic)
        .map(item => JSON.stringify([item.practice, item.component?.sha256, item.criterion]))).size > 1);
      const selected = matchesScope.filter(item => !request.basis || request.basis === item.basis);
      return { ...result(project, selected.slice(-16)), conflicts: conflicts.slice(0, 16),
        gap: conflicts.length ? 'CONFLICTING_LESSONS' : selected.length > 16 ? 'MORE_LESSONS' : undefined };
    }
    const item = request.action==='lesson_review' && !request.lesson.revision
      ? items.find(i=>i.lessonId===request.lesson.lessonId)
      : find(items,{lessonId:request.lesson.lessonId,revision:request.lesson.revision!});
    if (!item) throw unavailable('The lesson is not present in this workspace.');
    switch (request.action) {
      case 'lesson_review': {
        // Evidence availability is a read-time judgement. Only an explicit decision changes the receipt.
        const view = {...item};
        const resolved=active(transaction, item, proof, false, code => {
          view.status = 'suspended';
          view.reason = code;
        });
        const application=request.application;
        if (!application) return result(project, [view]);
        if (!request.lesson.revision || !resolved || !matches(item,{...application,project}) ||
            resolved.binding && resolved.binding.model!==application.model)
          throw unavailable('Select a confirmed lesson for this target, task, agent and model.');
        const {content}=application;
        const line=resolved.text;
        const baseline=inspectTarget(transaction.files,project,item.target).baseline;
        if (!line.trim() || /[\r\n]/.test(line) || [baseline??'',content].some(text=>text.split(/\r?\n/).includes(line)))
          throw invalid('The lesson must add one distinct instruction to the candidate.');
        const newline=content.includes('\r\n')?'\r\n':'\n';
        const candidateContent=content+(!content||content.endsWith('\n')?'':newline)+line+newline;
        return {...result(project,[view]),candidateContent};
      }
      case 'lesson_confirm': {
        if (item.status === 'confirmed') { resolve(transaction, item, proof); break; }
        if (item.status !== 'pending') throw unavailable('Only a pending revision can be confirmed.');
        resolve(transaction, item, proof);
        authorize({effects:['asset'],project,operation:'lesson.confirm',details:{item}});
        item.status = 'confirmed';
        break;
      }
      case 'lesson_suspend':
        if (!clean(request.reason)) throw invalid('Supply a suspension reason.');
        authorize({effects:['asset'],project,operation:'lesson.suspend',details:{item,reason:request.reason}});
        item.status = 'suspended';
        item.reason = request.reason;
        break;
      case 'lesson_holdout': return holdout(transaction, item, items, request, proof);
    }
    return result(project, [item]);
  },[],(request.action==='lesson_review'||request.action==='lesson_confirm')&&request.lesson.revision
    ?{lessonId:request.lesson.lessonId,revision:request.lesson.revision}:undefined,op);
}

// Return identities only. Evidence must still be resolved for the exact revision before it can be used.
export function confirmedLessons(transaction: WorkspaceStorage, scope: Scope) {
  return journal(transaction,scope.project,(items,project)=>items
    .filter(item=>item.status==='confirmed' && matches(item,{...scope,project}))
    .map(({topic,lessonId,revision})=>({topic,lessonId,revision})));
}

function selectedLessons(transaction: WorkspaceStorage, scope: Scope, refs: Reference[], proof: LessonEvidence, frozen = false): Resolved[] {
  const selected = journal(transaction, scope.project, items => refs.map(ref => {
    const item = find(items, ref);
    return matches(item, scope) ? active(transaction, item, proof, frozen) : undefined;
  }), frozen?refs:[]);
  const found = selected.filter((value): value is Resolved => !!value);
  if (found.length !== refs.length || new Set(found.map(value => value.item.topic)).size !== refs.length) {
    throw unavailable('Select a single applicable confirmed revision per topic. Recheck its scope and evidence.');
  }
  return found;
}

function incorporate(selected: Resolved[], criteria: EvaluationPlan['criteria'], before: string | null, candidate?: string) {
  const next = [...criteria];
  const uses: LessonUse[] = [];
  const contributed = new Set<string>();
  for (const { item, text } of selected) {
    const { lessonId, revision, basis, criterion } = item;
    if (criterion && !next.some(rule => rule.id === criterion.id)) {
      next.push(criterion);
      uses.push({ lessonId, revision, basis, effect: 'criterion', criterionId: criterion.id });
    }
    if (candidate && !contributed.has(text) && !(before ?? '').split(/\r?\n/).includes(text) && candidate.split(/\r?\n/).includes(text)) {
      contributed.add(text);
      uses.push({ lessonId, revision, basis, effect: item.component ? 'component' : 'practice', sha256: digest(text) });
    }
  }
  if (next.length > 8) throw invalid('The selected lessons exceed the plan criterion limit.');
  return { criteria: next, uses };
}

type LessonScope=Pick<EvaluationPlan, 'project' | 'agent' | 'target' | 'taskKey' | 'lessons' | 'criteria'> &
    Partial<Pick<EvaluationPlan, 'model' | 'agentVersion' | 'isolation'>>;

export type LessonResolver=(scope:LessonScope,frozen:boolean,edit?:{before:string|null;after:string})=>ReturnType<typeof prepareLessons>;

export function prepareLessons(transaction:WorkspaceStorage,verified:LessonEvidence,
  scope:LessonScope,frozen:boolean,edit?:{before:string|null;after:string}) {
  if (!scope.lessons) return { criteria: scope.criteria, uses: [], advice: [] };
  if (!scope.taskKey?.trim() || scope.taskKey.trim() !== scope.taskKey) {
    throw new CoreError('INVALID_ARGUMENT', 'Choose an exact task key for lesson use.');
  }
  const selection={...scope,taskKey:scope.taskKey};
  const selected=selectedLessons(transaction,selection,scope.lessons,verified,frozen);
  if (selected.some(({ binding }) => binding &&
    (scope.model && binding.model !== scope.model || scope.isolation &&
      (binding.agentVersion !== scope.agentVersion || binding.isolation !== scope.isolation)))) {
    throw new CoreError('LESSON_UNAVAILABLE', 'The selected lesson was observed under different agent or model conditions.');
  }
  return { ...incorporate(selected, scope.criteria, edit?.before ?? null, edit?.after),
    advice: selected.map(({ item, text }) => ({
      topic: item.topic, basis: item.basis, practice: text, counterexample: item.counterexample, invalidWhen: item.invalidWhen,
    })) };
}
