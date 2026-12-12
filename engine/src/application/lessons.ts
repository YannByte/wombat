import type { Attribution, EvaluationPlan } from '@wombat/protocol';
import { CoreError } from '@wombat/protocol';
import { archivedRevision } from '../domains/change/index.js';
import { baselineSnapshot, contrastTrials, correctionText, reviewReflection, safeFile, sourceIdentity, trialEvidence, validateCriterion,
  type EvaluationPorts } from '../domains/evaluation/index.js';
import { attribute, incorporate, selectedLessons, type LessonPorts } from '../domains/lesson/index.js';

export const lessonPorts: LessonPorts = {
  evidence(reference) {
    const evidence = trialEvidence(reference);
    return { ...evidence, edit: archivedRevision(evidence.changeId, evidence.revision) };
  },
  compare: (control, treatment) => contrastTrials(control, treatment).comparisons,
  target(project, target) { baselineSnapshot(project, target); },
  validateCriterion,
  source(project, selected) {
    const source = sourceIdentity({ source: selected }, project)!;
    correctionText(project, source);
    return source;
  },
  safeFile, reflection: reviewReflection,
};

export function attribution(reference: Attribution['candidate'], feedback?: string) {
  return attribute(lessonPorts.evidence(reference), feedback);
}

export const prepareLessons: EvaluationPorts['lessons'] = (scope, frozen, edit) => {
  if (!scope.lessons) return { criteria: scope.criteria, uses: [], advice: [] };
  if (!scope.taskKey?.trim() || scope.taskKey.trim() !== scope.taskKey) {
    throw new CoreError('INVALID_ARGUMENT', 'Choose an exact task key for lesson use.');
  }
  const selected = selectedLessons({ ...scope, taskKey: scope.taskKey }, scope.lessons, lessonPorts, frozen);
  if (scope.isolation && selected.some(({ binding }) => binding &&
    (binding.hostVersion !== scope.hostVersion || binding.model !== scope.model || binding.isolation !== scope.isolation))) {
    throw new CoreError('LESSON_UNAVAILABLE', 'The selected lesson was observed under different host or model conditions.');
  }
  return { ...incorporate(selected, scope.criteria, edit?.before ?? null, edit?.after),
    advice: selected.map(({ item, text }) => ({
      topic: item.topic, basis: item.basis, practice: text, counterexample: item.counterexample, invalidWhen: item.invalidWhen,
    })) };
};

export function recheckLessons(plan: EvaluationPlan) {
  if (plan.lessons) prepareLessons(plan, true);
}
