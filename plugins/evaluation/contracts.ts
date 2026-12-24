import {
  activationVersion, agent, bool, continueToken, count, digest, enumOf, generation, integer,
  list, note, nullableDigest, optional, property, ref, role, runState, shape, stepBudgetMs, text,
  totals, usage,
} from '../../scripts/schema-fields.ts';
import {
  blind, caseType, companions, criteria, lessonRefs, loading, probeCase, requires, selection,
  tags,
} from '../workspace/contract-fields.ts';
import {
  attemptsLimit, delta, evaluationRef, execution, prerequisiteRef, purpose, ratio, runTimeout,
  task, trialRef, trialTimeout,
} from './contract-fields.ts';

const discoveryState = enumOf('present', 'absent', 'unconfirmed');
const toolDiagnostics={environmentError:optional(text)};
const environment=shape({
  provider:note,revision:count,platform:note,arch:note,isolation:note,fingerprint:digest,
  permissions:shape({network:enumOf('none'),write:enumOf('trial-only')}),
  tools:list(shape({name:note,sha256:digest,version:note}),16),
});
const mounted = list(shape({path:note,sha256:digest}),8);
const reviewAttempts = list(ref('RoleAttempt'), 65);
const preference = enumOf('A','B','tie');
const recommendation = enumOf('baseline','candidate','tie');
const repetitions={type:'integer',enum:[1,3,5]};
const blindOutcome=enumOf('win','tie','loss','unconfirmed');
const metric=enumOf('task_pass','activation');
const paired={purpose,metric,planned:count,valid:count,delta:optional(delta)};
const reduction=enumOf('mean','all');
const pairedSummary=shape({
  reduction,
  cases:list(shape({...paired,caseId:note,revision:digest,
    preference:optional(shape({wins:count,ties:count,losses:count,unconfirmed:count,
      outcome:enumOf('improved','unchanged','regressed','unconfirmed')})),
    outcome:enumOf('improved','unchanged','regressed','incomparable','unconfirmed'),
    baseline:optional(ratio),candidate:optional(ratio),minimum:optional(ratio),
    failures:list(integer,5),regressions:list(integer,5),gaps:list(note,5)})),
  totals:list(shape({...paired,completeCases:count,counts:shape({improved:count,unchanged:count,regressed:count,
    incomparable:count,unconfirmed:count})}),6),
});
const caseSettings=optional(list(shape({caseId:note,repetitions:optional(repetitions),purpose:optional(purpose),threshold:optional(ratio)}),64));
const suiteMode = enumOf('regression','model_upgrade','harness_pruning');
const runKey = {project:text,suiteRunId:note};
const stats = list(shape({split:enumOf('development','holdout'),side:enumOf('baseline','candidate'),
  hits:count,misses:count,falseTriggers:count,correctNegatives:count,explicitLoads:count,unconfirmed:count}),4);

export const actions = [
  shape({action:property('suite_plan'),project:text,agent,mode:suiteMode,...execution,repetitions:optional(repetitions),
    caseSettings,
    model:optional(note),baselineModel:optional(note),
    candidateModel:optional(note),changeId:optional(note),revision:optional(digest),target:optional(note),tags:optional(tags),
    suiteId:optional(note),caseIds:optional(list(note)),trialTimeoutMs:optional(trialTimeout),maxSessions:optional(integer),timeoutMs:optional({type:'integer',minimum:1000,maximum:1800000}),...selection}),
  shape({action:property('suite_run'),...runKey,requestId:note,stepBudgetMs}),
  shape({action:property('suite_resume'),...runKey,requestId:note,stepBudgetMs,continueToken}),
  shape({action:property('suite_pause'),...runKey,segmentId:digest}),
  shape({action:property('suite_cancel'),...runKey,segmentId:digest}),
  shape({action:property('suite_stop'),...runKey,segmentId:digest}),
  shape({action:property('suite_status'),...runKey}),
  shape({action:property('suite_summarize'),...runKey,reduction}),
  shape({ action: property('skill_evaluate'), ...generation, changeId: text, revision: digest, agent,
    files: optional(list(text, 32)), model: optional(note), cases: optional(list(probeCase, 24)),
    descriptionOnly: optional(bool), timeoutMs: optional({ type: 'integer', minimum: 1000, maximum: 240000 }),
  }),
  shape({ action: property('evaluation_plan'), changeId: text, revision: digest, ...task,
    mode: optional(enumOf('compare', 'candidate')), baseline: optional(evaluationRef) }),
  shape({ action: property('evaluation_plan'), mode: property('baseline'), project: text, target: note,
    ...task }),
  shape({ action: property('evaluation_run'), stepBudgetMs, evaluationId: text, requestId: note }),
  shape({ action: property('evaluation_resume'), stepBudgetMs, continueToken, evaluationId: text, runId: text, requestId: note }),
  shape({ action: property('evaluation_rerun'), stepBudgetMs, evaluationId: text, requestId: note }),
  shape({ action: property('evaluation_assessment'), reference:evaluationRef }),
  shape({ action: property('evaluation_rescore'), reference:evaluationRef,requestId:note }),
  shape({ action: property('evaluation_pause'), evaluationId:text,runId:text,segmentId:digest }),
  shape({ action: property('evaluation_cancel'), evaluationId:text,runId:text,segmentId:digest }),
  shape({ action: property('evaluation_stop'), evaluationId:text,runId:text,segmentId:digest }),
  shape({ action: property('evaluation_status'), evaluationId: text, runId: optional(text) }),
];

export const definitions = {
  SuiteRow:shape({...toolDiagnostics,caseId:note,revision:digest,title:note,target:note,caseType,metric,purpose,repetitions,repetition:integer,threshold:ratio,
    pair:optional(shape({preference:optional(blindOutcome),before:optional(ratio),after:optional(ratio),failure:bool,regression:bool,
      incomparable:optional(bool),gap:optional(note)})),status:enumOf('pending','running','completed','failed','skipped'),
    reason:optional(text),stalePaths:optional(list(text,36)),scopeSha256:digest,sessions:count,minimumSessions:count,plannedChecks:count,
    children:optional(list(shape({evaluationId:note,allocated:count,spent:count,closed:bool}),2)),
    trials:optional(list(evaluationRef,2)),skillEvaluationIds:optional(list(note,2)),prompts:optional(list(shape({id:text,prompt:text}),24)),stats:optional(stats),
    comparisons:optional(list(ref('EvaluationComparison'),8)),criteria:optional(list(shape({criterionId:note,mandatory:optional(bool),status:enumOf('pass','fail','unconfirmed')}),8)),
    usage:optional(totals)}),
  SuiteResult:shape({runState,sourceSuiteRunId:optional(note),methodSha256:digest,interactionSha256:optional(digest),reduction,...execution,needs:shape({task:bool,skill:bool,content:bool,blind:bool}),kind:property('suite'),segmentId:optional(digest),assemblySha256:optional(digest),executionScopeSha256:optional(digest),...runKey,suite:optional(shape({id:note,revision:digest})),mode:suiteMode,agent,models:list(note,2),effectiveScope:loading,
    userFiles:mounted,status:enumOf('planned','running','interrupted','completed','stopped'),reason:optional(text),
    rows:list(ref('SuiteRow'),320),summary:optional(pairedSummary),estimatedSessions:count,maxSessions:count,sessions:count,trialTimeoutMs:optional(trialTimeout),timeoutMs:count,elapsedMs:count,
    usage:optional(totals),changeId:optional(note),revision:optional(digest)}),
  AssessmentResult:shape({
    kind:property('assessment'),reference:evaluationRef,previous:optional(evaluationRef),
    scoringSha256:digest,comparedWith:optional(evaluationRef),
    origin:enumOf('original','rescore','human'),human:optional(shape({source:property('terminal'),comment:note,criteria:list(note,8)})),createdAt:text,rulesSha256:digest,evidenceSha256:digest,
    reviewer:optional(note),requestId:optional(note),executionScopeSha256:optional(digest),
    criteria:list(ref('EvaluationCriterionResult'),8),attempts:optional(reviewAttempts),
    comparisons:optional(list(ref('EvaluationComparison'),8)),
  }),
  EvaluationResult: shape({
    kind: property('evaluation'), outputVersion: { const: 1, type: 'integer' },
    plan: ref('EvaluationPlan'), run: optional(ref('EvaluationRun')),
    improvement:optional(ref('ImprovementPlan')),
  }),
  EvaluationPlan: shape({
    companions,
    methodSha256:digest,interactionSha256:digest,
    reviewPolicy:shape({discovery:bool,followup:bool,conflict:bool}),
    lessonBinding:optional(digest),
    reviews:shape({content:bool,blind:bool}),
    staticCheck:optional(shape({materials:list(shape({path:text,sha256:digest})),reference:prerequisiteRef,factsSha256:digest,assemblySha256:digest,
      revisions:list(shape({rule:note,revision:note}),32)})),
    ...execution,probeOnly:optional(bool),reviewerBinding:optional(digest),scoringSha256:digest,assemblySha256:optional(digest),contextSha256:optional(digest),
    parentRun:optional(shape({kind:enumOf('suite','exploration'),id:note})),effectiveScope:optional(loading),userFiles:optional(mounted),fixture:optional(shape({caseId:note,revision:digest})),
    evaluationId: text, changeId: optional(text), revision: optional(digest), activationVersion: optional(activationVersion), project: text, target: text,
    status: enumOf('ready','blocked'), capabilityGap: optional(text), createdAt: text,
    mode: enumOf('compare','candidate','baseline'), baseline: optional(evaluationRef),
    blind: optional(blind), taskKey: optional(note),
    lessons: optional(lessonRefs), lessonUses: optional(list(ref('LessonUse'), 8)),
    agent, model: text, agentVersion: optional(text), isolation: optional(digest), requires, environment:optional(environment), ...toolDiagnostics,
    promptSha256: digest, snapshotSha256: digest, source: optional(shape({ path: text, line: optional(integer), sha256: digest })),
    inputs: list(shape({ path: text, sha256: digest, executable: bool, workspaceDependency:optional(bool) }), 128), criteria,
    trialTimeoutMs: trialTimeout, runTimeoutMs: runTimeout, maxSessions:integer, maxAttempts: attemptsLimit,
    specs: list(ref('TrialSpec'), 2),
  }),
  TrialSpec: shape({
    specId: text, variant: enumOf('baseline','candidate'), revision: optional(digest),
  }),
  EvaluationRun: shape({runState,probe:optional(shape({reference:trialRef,sha256:digest})),
    segmentId:optional(digest),
    executionScopeSha256:optional(digest),sessions:count,usage:optional(totals),
    runId: text, status: enumOf('running','completed','failed','cancelled','interrupted','awaiting_review','stopped'),
    startedAt: text, elapsedMs: count, reason: optional(text), recoverable: optional(bool),
    trials: list(ref('EvaluationTrial'), 8), reusedTrialIds: list(text, 2), pendingSpecIds: list(text, 2),
    comparisons: list(ref('EvaluationComparison'), 8), candidate: optional(evaluationRef), baseline: optional(evaluationRef),
    attempts: optional(reviewAttempts),
    blind: optional(shape({ gap: optional(text), seal: optional(digest), results: list(shape({
      dimension: note, preference, favored: recommendation, reason: note, quoteA: note, quoteB: note,
    }), 4) })),
  }),
  EvaluationTrial: shape({reviewPending:optional(bool),
    actual:optional(shape({agent,model:note,effort:optional(note),serviceTier:optional(note)})),
    usage:optional(usage),
    trace:optional(shape({ complete:bool, environmentSha256:optional(digest), detailSha256:optional(digest), detailPath:optional(text),
      harness:optional(shape({target:text,sha256:nullableDigest,status:enumOf('observed','absent','unconfirmed'),
        companions:optional(list(shape({path:note,sha256:nullableDigest,status:enumOf('observed','absent','unconfirmed','unsupported')}),7)),
        sources:list(shape({path:text,sha256:digest}),64)})), events:list(shape({
      itemId:note, phase:enumOf('started','finished'), kind:enumOf('command','fileChange'),
      commandSha256:optional(digest), tool:optional(note), exitCode:optional({type:'integer'}),
      path:optional(note), durationMs:optional(count),
    }),64) })),
    trialId: text, specId: text, previousTrialId: optional(text),
    status: enumOf('running','completed','failed','cancelled','interrupted','timed_out'),
    startedAt: text, finishedAt: optional(text), reason: optional(text), threadId: optional(text), turnId: optional(text),
    attempts: optional(reviewAttempts), artifacts: list(ref('EvaluationArtifact'), 4), criteria: list(ref('EvaluationCriterionResult'), 8),
  }),
  EvaluationArtifact: shape({
    path: text, status: enumOf('new','changed','unchanged','missing','unreadable'), partial: bool,
    sha256: optional(digest), bytes: optional(count), storedPath: optional(text),
  }),
  EvaluationCriterionResult: shape({
    mandatory: optional(bool),
    reviews:optional(list(shape({
      stage:enumOf('initial','followup','conflict'),disputed:optional(bool),attemptId:text,status:enumOf('pass','fail','unconfirmed'),
      reason:text,quote:note,beforeQuote:optional(note),gap:optional(note),artifactPath:optional(text),itemIds:optional(list(text,12)),
      leads:optional(list(note,12)),
    }), 3)),
    criterionId: text, status: enumOf('pass','fail','unconfirmed'), evidence: enumOf('command','artifact','complete_trace','insufficient','content'),
    quote: optional(note), gap: optional(note),
    itemIds: optional(list(text, 12)), artifactPath: optional(text), reason: text,
  }),
  EvaluationComparison: shape({mandatory:optional(bool),
    criterionId: text, outcome: enumOf('improved','baseline_passed','preserved','restored','regressed','criterion_failed','unconfirmed'),
    candidate: evaluationRef, baseline: evaluationRef,
  }),
  SkillEvaluation: shape({
    project:optional(text),
    stats:optional(stats),completed:optional(bool),
    timeouts:optional(list(shape({id:note,side:enumOf('baseline','candidate'),usage}),256)),
    kind: property('skill_evaluation'), evaluationId: text, changeId: text, revision: digest, agent, agentVersion: optional(text),
    model: optional(text), ...generation,reportPath: text, target: text, staticOnly: bool, descriptionOnly: bool,
    inputs: list(shape({ path: text, sha256: digest }), 32),
    baseline: ref('SkillDiscoveryResult'), candidate: ref('SkillDiscoveryResult'),
    cases: list(shape({
      id: text, prompt: text, promptSha256: digest, kind: enumOf('positive', 'negative', 'explicit'), split: optional(enumOf('development', 'holdout')),
      baseline: ref('SkillCaseResult'), candidate: ref('SkillCaseResult'),
    }), 24),
  }),
  SkillDiscoveryResult: shape({
    static: discoveryState, native: discoveryState, sha256: nullableDigest,
    relatedPaths: list(text, 32), reason: optional(text),
  }),
  SkillCaseResult: shape({
    usage:optional(usage),
    outcome: enumOf('correct_trigger', 'correct_non_trigger', 'missed_trigger', 'false_trigger', 'explicit_load', 'unconfirmed'),
    evidence: enumOf('native_read', 'complete_observation', 'unavailable'),
    threadId: optional(text), turnId: optional(text), itemId: optional(text), reason: optional(text),
  }),
};

export const references = {actions:['case_save', 'case_draft'], results:['ExplorationResult', 'EvaluationCase', 'CaseResult']};
export const records = ['EvaluationPlan', 'EvaluationRun', 'AssessmentResult', 'SkillEvaluation', 'SuiteResult', 'CaseResult', {name:'PlanRequest',action:'evaluation_plan'}];
export const results = ['AssessmentResult', 'SkillEvaluation', 'EvaluationResult', 'SuiteResult'] as const;
