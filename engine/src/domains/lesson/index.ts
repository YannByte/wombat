import path from 'node:path';
import { CoreError } from '@wombat/protocol';
import type { AgentRequest, EvaluationComparison, EvaluationPlan, LessonResult, LessonRevision, LessonUse, ReflectionResult } from '@wombat/protocol';
import { digest, readRegularBytes } from '../../infra/workspace-files.js';
import { delta, supportedComponent, type Evidence, type Trial } from './attribution.js';
import { append, find, invalid, journal, result, unavailable, type Draft, type Reference } from './store.js';

export { attribute } from './attribution.js';
export type { Evidence } from './attribution.js';
type Request = Extract<AgentRequest['params'], { action: `lesson_${string}` }>;
type Scope = Pick<LessonRevision, 'project' | 'target' | 'host' | 'taskKey'>;
type Resolved = { item: LessonRevision; text: string; binding?: Pick<EvaluationPlan, 'model' | 'hostVersion' | 'isolation'> };
export type LessonPorts = {
  evidence(reference: Trial): Evidence;
  reflection(id: string): ReflectionResult;
  compare(control: Trial, treatment: Trial): EvaluationComparison[];
  target(project: string, target: string): void;
  validateCriterion(criterion: EvaluationPlan['criteria'][number], target: string): void;
  source(project: string, selected: { path: string; line?: number }): NonNullable<LessonRevision['source']>;
  safeFile(name: string): string;
};

const same = (a: Reference, b: Reference) => a.lessonId === b.lessonId && a.revision === b.revision;
const matches = (item: Scope, scope: Scope) => item.project === scope.project && item.host === scope.host &&
  item.target === scope.target && item.taskKey === scope.taskKey;
const clean = (value: string) => value.trim() === value && value.length > 0 && !/[\x00-\x1f\x7f]/.test(value);

function dependency(project: string, name: string, ports: LessonPorts) {
  return digest(readRegularBytes(path.join(project, ports.safeFile(name)), 1024 * 1024).bytes);
}

function checkTrial(item: LessonRevision, evidence: Evidence) {
  const { plan, edit } = evidence;
  if (plan.project !== item.project || edit.project !== item.project || plan.target !== item.target || plan.host !== item.host ||
      (plan.taskKey && plan.taskKey !== item.taskKey) || (edit.phase && edit.phase !== 'applied')) {
    throw unavailable('The supporting trial is outside the requested scope or its change was undone.');
  }
}

function resolve(item: LessonRevision, ports: LessonPorts): Resolved {
  // Check that the destination is safe. Evidence belongs to the archived revision, even after later edits.
  ports.target(item.project, item.target);
  if (item.criterion) ports.validateCriterion(item.criterion, item.target);
  if (item.reflectionId) ports.reflection(item.reflectionId);
  for (const entry of item.dependencies) {
    if (dependency(item.project, entry.path, ports) !== entry.sha256) throw unavailable('A lesson dependency changed.');
  }
  if (item.basis === 'convention' && item.source) {
    if (ports.source(item.project, item.source).sha256 !== item.source.sha256) throw unavailable('The correction source changed.');
    return { item, text: item.practice };
  }
  if (!item.component || !item.verification || !item.criterionId) throw unavailable('No isolated improvement supports this proposal.');
  const evidence = ports.evidence(item.verification);
  checkTrial(item, evidence);
  const component = supportedComponent(evidence, item.criterionId);
  if (!component || JSON.stringify(component) !== JSON.stringify(item.component)) {
    throw unavailable('The verified component changed.');
  }
  if (evidence.plan.source && dependency(item.project, evidence.plan.source.path, ports) !== evidence.plan.source.sha256) {
    throw unavailable('The original source changed.');
  }
  const text = evidence.edit.after.split(/\r?\n/)[component.line - 1];
  if (!text || digest(text) !== component.sha256 || Buffer.byteLength(text) > 4096) throw unavailable('The component cannot be read safely.');
  if (item.basis === 'holdout') {
    if (!item.holdout || !item.previous) throw unavailable('The holdout references are incomplete.');
    const { control, treatment } = item.holdout;
    const left = ports.evidence(control), right = ports.evidence(treatment);
    checkTrial(item, left);
    checkTrial(item, right);
    if (!ports.compare(control, treatment).some(row => row.outcome === 'improved' && row.criterionId === item.criterionId)) {
      throw unavailable('The holdout can no longer be verified.');
    }
  }
  return { item, text, binding: evidence.plan };
}

function active(item: LessonRevision, ports: LessonPorts, frozen = false): Resolved | undefined {
  if (item.status !== 'confirmed' && !(frozen && item.status === 'superseded')) return;
  try { return resolve(item, ports); }
  catch (error) {
    if (!(error instanceof CoreError)) throw error;
    if (error.code === 'WORKSPACE_BUSY') throw error;
    item.status = 'suspended';
    item.reason = error.code;
    return;
  }
}

function propose(request: Extract<Request, { action: 'lesson_propose' }>, project: string,
  items: LessonRevision[], ports: LessonPorts) {
  const { taskKey, host, target, topic, practice, invalidWhen, counterexample, previous, criterion } = request;
  if (![taskKey, topic, practice, invalidWhen, counterexample].every(clean)) throw invalid('Supply precise lesson conditions and a practice.');
  ports.target(project, target);
  if (criterion) ports.validateCriterion(criterion, target);
  const dependencies = [...new Set(request.dependencies ?? [])].map(name => ({
    path: name, sha256: dependency(project, name, ports),
  }));
  const draft: Draft = { project, target, host, taskKey, topic, practice, invalidWhen, counterexample,
    previous, criterion, dependencies, basis: 'source' in request ? 'convention' : 'observation' };
  if ('source' in request) {
    draft.source = ports.source(project, request.source);
  } else {
    draft.verification = request.verification;
    draft.criterionId = request.criterionId;
    const evidence = ports.evidence(request.verification);
    if (!matches(draft, {
      project: evidence.plan.project, target: evidence.plan.target, host: evidence.plan.host, taskKey: evidence.plan.taskKey ?? taskKey,
    })) throw invalid('The trial does not support this lesson scope.');
    draft.component = supportedComponent(evidence, request.criterionId);
    if (!draft.component) return { ...result(project), gap: 'NO_ISOLATED_IMPROVEMENT' };
  }
  if (request.reflectionId) {
    const report = ports.reflection(request.reflectionId);
    const trial = draft.verification;
    const cited = trial ? [report.attribution, ...(report.alternatives ?? [])].some(value =>
      value?.candidate.evaluationId === trial.evaluationId && value.candidate.runId === trial.runId &&
      value.candidate.trialId === trial.trialId) : JSON.stringify(draft.source) === JSON.stringify(report.source);
    if (report.project !== project || report.host !== host || !cited) throw invalid('The reflection has different evidence.');
    draft.reflectionId = request.reflectionId;
  }
  return result(project, [append(items, draft)]);
}

function holdout(item: LessonRevision, items: LessonRevision[], request: Extract<Request, { action: 'lesson_holdout' }>,
  ports: LessonPorts): LessonResult {
  const { control, treatment } = request;
  const output = result(item.project);
  const resolved = active(item, ports);
  if (!resolved || !item.verification || !item.component) return { ...output, gap: 'VERIFIED_COMPONENT_REQUIRED' };
  const left = ports.evidence(control), right = ports.evidence(treatment);
  checkTrial(item, left);
  checkTrial(item, right);
  const original = ports.evidence(item.verification);
  const comparisons = ports.compare(control, treatment);
  if (right.plan.hostVersion !== original.plan.hostVersion || right.plan.isolation !== original.plan.isolation ||
      right.plan.model !== original.plan.model) throw invalid('A holdout requires the original provider, host and model.');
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
  if (comparisons.some(row => row.outcome === 'regressed')) return { ...output, impact: 'regressed' };
  if (comparisons.some(row => row.outcome === 'unconfirmed')) return { ...output, impact: 'unconfirmed' };
  if (!comparisons.some(row => row.outcome === 'improved' && row.criterionId === item.criterionId) ||
      right.trial.criteria.some(row => row.status !== 'pass')) return { ...output, impact: 'proposal_only' };
  const { lessonId, revision, status, reason, ...draft } = item;
  output.impact = 'improved';
  output.lessons.push(append(items, { ...draft, previous: { lessonId, revision }, basis: 'holdout', holdout: { control, treatment } }));
  return output;
}

export function lessonAction(request: Request, ports: LessonPorts): LessonResult {
  return journal(request.project, (items, project) => {
    if (request.action === 'lesson_propose') return propose(request, project, items, ports);
    if (request.action === 'lesson_query') {
      const matchesScope = items.filter(item => matches(item, { ...request, project }) && active(item, ports));
      const topics = new Set(matchesScope.map(item => item.topic));
      const conflicts = [...topics].filter(topic => new Set(matchesScope.filter(item => item.topic === topic)
        .map(item => JSON.stringify([item.practice, item.component?.sha256, item.criterion]))).size > 1);
      const selected = matchesScope.filter(item => !request.basis || request.basis === item.basis);
      return { ...result(project, selected.slice(-16)), conflicts: conflicts.slice(0, 16),
        gap: conflicts.length ? 'CONFLICTING_LESSONS' : selected.length > 16 ? 'MORE_LESSONS' : undefined };
    }
    const item = find(items, request.lesson);
    switch (request.action) {
      case 'lesson_review':
        active(item, ports);
        break;
      case 'lesson_confirm': {
        if (item.status === 'confirmed') { active(item, ports); break; }
        if (item.status !== 'pending') throw unavailable('Only a pending revision can be confirmed.');
        const prior = items.find(row => row.lessonId === item.lessonId && row.status === 'confirmed');
        if (prior && (!item.previous || !same(item.previous, prior))) throw unavailable('The confirmation is stale.');
        resolve(item, ports);
        if (prior) prior.status = 'superseded';
        item.status = 'confirmed';
        break;
      }
      case 'lesson_suspend':
        if (!clean(request.reason)) throw invalid('Supply a suspension reason.');
        item.status = 'suspended';
        item.reason = request.reason;
        break;
      case 'lesson_holdout': return holdout(item, items, request, ports);
    }
    return result(project, [item]);
  });
}

export function selectedLessons(scope: Scope, refs: Reference[], ports: LessonPorts, frozen = false): Resolved[] {
  const selected = journal(scope.project, items => refs.map(ref => {
    const item = find(items, ref);
    return matches(item, scope) ? active(item, ports, frozen) : undefined;
  }));
  const found = selected.filter((value): value is Resolved => !!value);
  if (found.length !== refs.length || new Set(found.map(value => value.item.topic)).size !== refs.length) {
    throw unavailable('Select a single applicable confirmed revision per topic. Recheck its scope and evidence.');
  }
  return found;
}

export function incorporate(selected: Resolved[], criteria: EvaluationPlan['criteria'], before: string | null, candidate?: string) {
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
