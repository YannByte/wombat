import {
  adviceSource, agent, bool, continueToken, count, digest, effort, enumOf, generation, integer,
  list, note, optional, property, ref, role, runState, shape, stepBudgetMs, text,
} from '../../scripts/schema-fields.ts';
import {
  evaluationRef, execution, prerequisiteRef, ratio, task, trialRef, trialTimeout,
} from '../evaluation/contract-fields.ts';
import {
  identity, lessonRef, lessonRefs, parent, source,
} from '../workspace/contract-fields.ts';
import {
  exploration, explorationTimeout, findingRefs, issueRef, methodData, methodPreview,
  methodSettings, properties, steps, verification,
} from './contract-fields.ts';

const evidenceRef=shape({evaluationId:text,runId:text,trialId:text,assessmentId:optional(digest)});
const attemptSource=enumOf('current','isolated','method');
const handoff=optional(shape({handoffId:digest,role,inputPath:text,baselinePath:text,contractPath:optional(text),contractSha256:optional(digest)}));
// Only the bound method interprets options, its checkpoint and attempt annotations.
const annotations={...properties,additionalProperties:note};
const editPaths=optional({...list(note,8),minItems:1,uniqueItems:true});
const reflectionProposal=shape({cue:note,practice:note,observation:note,evidence:note,hypothesis:note,nextTest:note,limitation:note});
const editObservations=list(shape({line:integer,evidence:note,delta:note,limitation:note}));
const reflectionAdvice={oneOf:[reflectionProposal,shape({noEntry:note,edits:optional(editObservations)})]};
const tokenCounts={sessions:count,observed:count,input:optional(count),cached:optional(count),uncached:optional(count),
  output:optional(count),reasoning:optional(count),total:optional(count),cacheHitRate:optional(ratio)};
const tokenUsage=shape({total:shape(tokenCounts),roles:list(shape({role,...tokenCounts}),10000),
  currentSessionCalls:count,unattributedSessions:count});
const allocation=shape({allocated:count,spent:count,closed:bool});
const rechecks=optional(list(shape({checkId:note,findingId:digest,recheckId:note,passed:bool}),8));
const attemptFields={proposalSha256:optional(digest),reusedFrom:optional(digest),
  attemptId:note,role,source:attemptSource,inputSha256:digest,action:note,explanation:note,reason:note,notes:optional(list(note)),
  parents:list(parent,100),metadata:optional(annotations),
};
const attempt={oneOf:[
  shape({...attemptFields,kind:enumOf('edit','reuse'),rechecks,changeId:text,revision:digest,
    allocation:optional(allocation),references:optional(list(evidenceRef,16)),
    citations:optional(list(shape({reference:evidenceRef,criterionId:note,attemptId:optional(text)}),16)),evidence:note,
    evaluationId:optional(text),probe:optional(trialRef),verification:optional(evaluationRef),eligible:bool}),
  shape({...attemptFields,kind:property('original'),control:optional(ref('ControlTrial'))}),
  shape({...attemptFields,kind:enumOf('skip','pending')}),
]};

export const actions = [
  shape({action:property('improvement_status'),project:text,explorationId:digest,includeUsage:optional(bool)}),
  shape({action:property('improvement_stop'),project:text,explorationId:digest,segmentId:digest}),
  shape({action:property('improvement_start'),project:text,proposal:shape({
    agent,target:note,paths:editPaths,goal:note,preserve:note,taskId:optional(note),source:optional(source),findings:findingRefs,issue:issueRef,options:methodData,
    improverSource:adviceSource,improverAgent:optional(agent),improverModel:optional(note),improverEffort:effort,
    improverSpeed:generation.speed,timeoutMs:optional(explorationTimeout),maxSessions:optional(count),requestId:note})}),
  shape({action:property('improvement_start'),stepBudgetMs,timeoutMs:optional(explorationTimeout),project:text,checkId:note,findingId:digest}),
  shape({action:property('improvement_resume'),project:text,explorationId:digest,segmentId:digest,stepBudgetMs,continueToken,handoffId:optional(digest),result:optional({type:'object',maxProperties:32,additionalProperties:true})}),
  shape({ action: property('improvement_plan'), mode: property('baseline'), project: text, target: note,
    ...task, exploration }),
  shape({action:property('improvement_plan'),...identity,paths:editPaths,findings:findingRefs,issue:issueRef,staticCheck:optional(prerequisiteRef),goal:note,agent,model:note,...execution,
    taskKey:optional(note),lessons:optional(lessonRefs),
    trialTimeoutMs:optional(trialTimeout),
    improverAgent:optional(agent),improverEffort:effort,improverSpeed:generation.speed,improverSource:optional(adviceSource),improverModel:optional(note),...methodSettings,steps,
    maxSessions:optional({type:'integer',minimum:1,maximum:100}),timeoutMs:optional(explorationTimeout)}),
  shape({ action: property('improvement_start'),planId:optional(text), stepBudgetMs, baseline: evaluationRef, requestId: note }),
  shape({action:property('exploration_submit'),planId:optional(text),project:text,stepBudgetMs,baseline:evaluationRef,handoffId:digest,role,
    result:{type:'object',maxProperties:32,additionalProperties:true}}),
  shape({ action: property('exploration_pause'),planId:optional(text), baseline: evaluationRef, segmentId:digest }),
  shape({ action: property('exploration_cancel'),planId:optional(text), baseline: evaluationRef, segmentId:digest }),
  shape({ action: property('exploration_stop'),planId:optional(text), baseline: evaluationRef, segmentId:digest }),
  shape({ action: property('exploration_status'),planId:optional(text), baseline: evaluationRef }),
  shape({action:property('reflection'),planId:optional(text),baseline:evaluationRef,attemptIds:{...list(note,15),minItems:1,uniqueItems:true},
    handoff:optional(property("current")),suggestion:optional(reflectionAdvice),feedback:optional(note),reflectorAgent:optional(agent),
    reflectorModel:optional(note),reflectorEffort:effort,reflectorSpeed:generation.speed}),
  shape({ action: property('reflection'), handoff:optional(property("current")),suggestion:optional(reflectionAdvice), verification: evaluationRef,
    reflectorAgent:optional(agent),reflectorModel:optional(note),reflectorEffort:effort,reflectorSpeed:generation.speed,
    feedback: optional(note), alternatives: optional(list(evaluationRef, 14)) }),
  shape({ action: property('reflection_review'), reflectionId: note }),
  shape({ action: property('reflection'), handoff:optional(property("current")),suggestion:optional(reflectionAdvice), project: text, source, agent, model: optional(note), ...generation }),
];

const parentLabels={...list(note,100),uniqueItems:true};
const capability=enumOf('evidence.read','evidence.correction','revision.register','check.recheck','evaluation.execute','evaluation.compare','agent.invoke');
export const definitions = {
  ImprovementPlan:shape({method:note,methodRevision:note,capabilities:{...list(capability,7),uniqueItems:true},
      reuseBaseline:optional(evaluationRef),reuseProposal:optional(digest),preview:methodPreview,
      estimate:shape({sessions:count}),verification:enumOf('behavioral','static','proposal'),deliveryRoles:parentLabels,sessions:{...list(role,16),uniqueItems:true},budget:exploration,sessionBinding:optional(digest),improverGap:optional(note),assemblySha256:digest}),
  ImprovementResult:shape({
    kind:property('improvement'),hostReview:optional(ref('RoleAttempt')),tokenUsage:optional(tokenUsage),project:text,method:note,methodRevision:note,explorationId:digest,assemblySha256:digest,
    verification:optional(verification),gaps:list(note,256),lessons:list(lessonRef,4),decision:optional(enumOf('no_change','review','verify','select')),
    source:{oneOf:[shape({baseline:evaluationRef,planId:optional(text)}),shape({checkId:note,findingId:digest}),shape({proposalId:digest})]},
    preview:methodPreview,
    reuse:optional(digest),
    observations:optional(list(shape({criterionId:note,before:note,after:note,outcome:note}),8)),
    status:enumOf('ready','running','paused','awaiting_review','awaiting_proposal','stopped'),
    segmentId:optional(digest),reason:optional(note),runState,handoff,
    attempts:list(shape({attemptId:note,role:note,reason:note,metadata:optional(annotations),reusedFrom:optional(digest),revision:optional(parent),
      evidence:optional(trialRef),recheckId:optional(note),rechecks}),10000),
    candidates:list(parent,10000),selection:optional(ref('DeliverySelection')),
  }),
  ExplorationResult: shape({runState,preview:methodPreview,planId:optional(text),observations:optional(list(shape({criterionId:note,before:note,after:note,outcome:note}),8)),
    explorationId:digest,method:note,methodRevision:note,completedSteps:count,
    lessons:list(lessonRef,4),decision:optional(enumOf('no_change','select','verify')),
    nominations:optional({...list(note,10000),uniqueItems:true}),
    controls:optional(list(ref('ControlTrial'),50)),
    pendingSelection:optional(shape({pool:list(trialRef,100),attempts:list(ref('RoleAttempt'),100)})),
    handoff,
    kind: property('exploration'), outputVersion: { const: 4, type: 'integer' }, baseline: evaluationRef,
    segmentId:optional(digest),assemblySha256:optional(digest),budget: exploration, sessions: count, elapsedMs: count, status: enumOf('running','ready','stopped','awaiting_review','paused','awaiting_proposal'),
    reason: optional(text), batches: list(ref('ExplorationBatch'), 100),
    selection:optional(ref('DeliverySelection')),
  }),
  DeliverySelection:shape({seal:digest,artifacts:list(ref('EvaluationArtifact'),4),comparisonId:digest,revision:optional(parent),pool:list(trialRef,100),selected:optional(trialRef),reason:note,
    excluded:list(shape({trial:trialRef,reason:note}),100),attempts:list(ref('RoleAttempt'),100)}),
  ControlTrial:shape({operationId:digest,evaluationId:text,allocation,trial:optional(trialRef),reason:optional(note)}),
  ExplorationBatch: shape({
    completed:optional(bool),reason:optional(note),origin:optional(trialRef),cursor:optional(methodData),
    requestId:note,calls:list(ref('RoleAttempt'),100),attempts:list(attempt,100),gaps:list(text,200),
  }),
  ReflectionResult: shape({
    exploration:optional(shape({explorationId:digest,baseline:evaluationRef,seal:digest,reason:note,
      attempts:list(shape({attemptId:note,trial:trialRef,revision:optional(parent),selected:bool,
        components:list(shape({line:integer,sha256:digest}),64)}),15)})),
    origin:optional(adviceSource),
    kind: property('reflection'), outputVersion: { const: 1, type: 'integer' }, project: text,
    hostReview:optional(shape({handoffId:digest,outputSha256:digest,actor:enumOf('current','subagent'),
      inheritance:enumOf('fresh','inherited','unknown'),evidence:list(text,64),gaps:list(text,32)})),
    reflectionId: optional(note), agent, reflectorAgent:optional(agent), alternatives: optional(list(ref('Attribution'), 14)),
    attribution: optional(ref('Attribution')), verification: optional(evaluationRef), source: optional(shape({ path: text, line: optional(integer), sha256: digest })),
    attempts: list(ref('RoleAttempt'), 2), gap: optional(text),
    proposal:optional(reflectionProposal),noEntry:optional(note),edits:optional(editObservations),
  }),
};

export const references = {actions:[], results:['EvaluationResult', 'EvaluationRun', 'EvaluationTrial', 'EvaluationPlan', 'Attribution', 'RoleAttempt']};
export const generateCommandValidator = true;
export const records = ['ImprovementPlan', 'ImprovementResult', 'ReflectionResult', 'ExplorationResult', 'DeliverySelection'];
export const results = ['ImprovementResult', 'ExplorationResult', 'ReflectionResult'] as const;
