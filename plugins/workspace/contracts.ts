import {
  activationVersion, agent, bool, content, count, digest, enumOf, generation, integer, list,
  note, nullableDigest, operationId, optional, property, ref, shape, text,
  evaluationRef,
} from '../../scripts/schema-fields.ts';
import {
  artifactCriterion, blind, caseStatus, caseType, commandCriterion, contentCriterion, criteria,
  details, filter, identity, inputMode, lessonRef, parent, probeCase, requires, source, tags,
  taskPrompt,
} from './contract-fields.ts';

const lessonScope = { project: text, agent, target: note, taskKey: note };
const lessonKind = enumOf('convention','observation','holdout');
const lessonRule = { oneOf: [commandCriterion, artifactCriterion, contentCriterion] };
const lessonDraft = {
  operationId, ...lessonScope, reflectionId: optional(note), practice: note, counterexample: note, invalidWhen: note, topic: note,
  dependencies: optional(list(note, 8)), criterion: optional(lessonRule), previous: optional(lessonRef),
};
const draftFields = {target:note,title:note,caseType,tags:optional(tags),...details};
const summaryFields = {caseId:note,revision:digest,title:note,tags,caseType,target:note,status:caseStatus,
  health:enumOf('ready','stale'),stalePaths:list(text,36)};
const materialRole=enumOf('input','trace','delivery','correction');
const selectedMaterial={path:note,role:materialRole,sha256:digest};
const taskKeys={project:text,taskId:note};

export const actions = [
  shape({action:property('task_list'),project:text}),
  shape({action:property('lesson_list'),project:text}),
  shape({action:property('suite_create'),project:text,suiteId:note,caseIds:list(note,64)}),
  shape({action:property('task_resolve'),project:text,prompt:taskPrompt,agent:optional(agent),
    materials:list(shape({...selectedMaterial,retain:bool}),32)}),
  shape({action:property('task_resolve'),project:text,sourceRef:note,agent,
    materials:list(shape({...selectedMaterial,retain:bool}),0)}),
  shape({action:property('task_read'),...taskKeys,artifactId:optional(note)}),
  shape({action:property('case_save'),project:text,title:note,target:optional(note),caseType:optional(caseType),
    tags:optional(tags),...details,fromTaskId:optional(note),fromEvaluationId:optional(note),fromRunId:optional(note),fromSkillEvaluationId:optional(note),
    source:optional(source),origin:optional(enumOf('manual','draft','correction'))}),
  shape({action:property('case_get'),project:text,caseId:note}),
  shape({action:property('case_list'),project:text,...filter}),
  shape({action:property('case_update'),...identity,...details,title:optional(note),tags:optional(tags),target:optional(note)}),
  shape({action:property('case_archive'),...identity}),
  shape({action:property('case_refresh'),...identity,inputMode:optional(inputMode)}),
  shape({action:property('case_export'),...identity,destination:text}),
  shape({action:property('case_draft'),project:text,agent,model:note,...generation,target:note,mode:enumOf('from_correction','from_skill'),
    source:optional(source),fromEvaluationId:optional(note),fromRunId:optional(note),neighbors:optional(list(note,4))}),
  shape({ action: property('propose'), operationId, project: text, path: text, expectedSha256: nullableDigest, content, goal: note,
    additionalFiles:optional(list(shape({path:note,expectedSha256:nullableDigest,content}),7)) }),
  shape({ action: property('propose'), operationId, project: text, changeId: text, activationVersion, content }),
  shape({ action: property('change_review'), includeEdits:optional(bool), project: text, changeId: text, revision: optional(digest) }),
  shape({ action: property('change_reselect'), project: text, changeId: text, revision: digest, activationVersion, reason: note, requestId: note, verification: optional(evaluationRef) }),
  shape({ action: property('change_apply'), preview: optional(bool), project: text, changeId: text, revision: digest, activationVersion, reviewedTreeSha256:optional(digest), verification: optional(evaluationRef) }),
  shape({ action: property('change_undo'), project: text, receiptId: text }),
  shape({ action: property('change_recheck'), project: text, receiptId: text }),
  shape({ action: property('lesson_propose'), ...lessonDraft, source }),
  shape({ action: property('lesson_propose'), ...lessonDraft, verification: evaluationRef, criterionId: note }),
  shape({ action: property('lesson_confirm'), project: text, lesson: lessonRef }),
  shape({ action: property('lesson_suspend'), project: text, lesson: lessonRef, reason: note }),
  shape({ action: property('lesson_review'), project: text, application:optional(shape({agent,model:note,target:note,taskKey:note,content})), lesson: shape({lessonId:note,revision:optional(digest)}) }),
  shape({ action: property('lesson_query'), ...lessonScope, basis: optional(lessonKind) }),
  shape({ action: property('lesson_holdout'), project: text, lesson: lessonRef, control: evaluationRef, treatment: evaluationRef }),
];

export const definitions = {
  TaskList:shape({kind:property('tasks'),project:text,tasks:list(shape({taskId:note,recordedAt:text,title:note}))}),
  TaskResult:shape({kind:property('task'),...taskKeys,prompt:taskPrompt,agent:optional(agent),origin:enumOf('manual','agent'),sourceRef:optional(note),
    recordedAt:text,materials:list(shape({...selectedMaterial,artifactId:note,bytes:count,retained:bool,
      executable:bool,available:bool}),32),gaps:list(note),selected:optional(shape({artifactId:note,base64:text}))}),
  EvaluationCase:shape({...identity,title:note,tags,caseType,target:note,status:caseStatus,
    origin:enumOf('manual','task','evaluation','skill_evaluation','correction','draft'),createdAt:text,updatedAt:text,
    provenance:optional(shape({taskId:optional(note),evaluationId:optional(note),trial:optional(evaluationRef),source:optional(source)})),targetExisted:bool,
    requires,inputMode,inputs:list(shape({path:note,sha256:digest,executable:bool,fixtureKey:optional(digest)}),32),
    prompt:optional(taskPrompt),criteria:optional(criteria),blind:optional(blind),probes:optional(list(probeCase,24))}),
  CaseResult:shape({kind:property('case'),suite:optional(shape({id:note,revision:digest})),project:text,workspace:optional(text),cases:list(shape(summaryFields)),
    item:optional(ref('EvaluationCase')),draft:optional(shape(draftFields)),attempts:optional(list(ref('RoleAttempt'),2)),
    gap:optional(text),exportPath:optional(text),hint:optional(text)}),
  Evidence: shape({
    source: text, basis: enumOf('static', 'agent_observation', 'execution'), fingerprint: optional(text),
    detail: text, line: optional(integer), column: optional(integer),
  }),
  HarnessAsset: shape({
    id:digest, kind:enumOf('instruction','memory','skill','tool','agent','hook','extension','configuration'),
    name:text, provider:text, layer:enumOf('workspace','user','managed','builtin','extension','runtime'),
    path:optional(text), nativeId:optional(text), fingerprint:optional(digest),
    activation:enumOf('always','on_demand','explicit','event','conditional'),
    availability:enumOf('expected','shadowed','unconfirmed','blocked'), reason:optional(text),
  }),
  Harness: shape({
    agent, surface:text, fingerprint:digest, assets:{type:'array',items:ref('HarnessAsset')},
    relations:{type:'array',items:shape({from:digest,to:optional(digest),path:optional(text),condition:optional(text),
      kind:enumOf('contains','provides','references','requires','triggers','overrides'),
      state:enumOf('present','missing','unknown','blocked'),fingerprint:optional(digest)})},
    gaps:{type:'array',items:text},
  }),
  LessonUse: shape({
    lessonId: note, revision: digest, basis: lessonKind, effect: enumOf('criterion','component','practice'),
    criterionId: optional(note), sha256: optional(digest),
  }),
  Attribution: shape({
    changeId: text, revision: digest, target: text, beforeSha256: nullableDigest, afterSha256: digest,
    candidate: evaluationRef, baseline: optional(evaluationRef), parents: list(parent, 100),
    components: list(shape({ line: integer, sha256: digest, effect: enumOf('helpful','harmful','unchanged','unattributed') }), 64),
    observations: list(shape({ criterionId: note, effect: enumOf('helpful','harmful','unchanged','unattributed'),
      before: optional(ref('EvaluationCriterionResult')), after: ref('EvaluationCriterionResult') }), 8),
    isolated: bool, reason: optional(text), feedback: optional(note),
  }),
  LessonRevision: shape({
    lessonId: note, revision: digest, previous: optional(lessonRef), reflectionId: optional(note), basis: lessonKind,
    project: text, target: note, agent, taskKey: note, topic: note, practice: note,
    counterexample: note, invalidWhen: note, criterion: optional(lessonRule),
    dependencies: list(shape({ path: note, sha256: digest }), 8),
    source: optional(shape({ path: note, line: optional(integer), sha256: digest })),
    verification: optional(evaluationRef), criterionId: optional(note),
    component: optional(shape({ changeId: text, revision: digest, path: note, line: integer, sha256: digest })),
    holdout: optional(shape({ control: evaluationRef, treatment: evaluationRef })),
    status: enumOf('pending','confirmed','suspended','superseded'), reason: optional(text),
  }),
  LessonResult: shape({
    kind: property('lesson'), outputVersion: { const: 1, type: 'integer' }, project: text,
    candidateContent:optional(content), lessons: list(ref('LessonRevision'), 16), catalog: optional(list(shape({lessonId:note,revision:digest,topic:note,status:note,basis:lessonKind}))), conflicts: list(note, 16), gap: optional(text),
    impact: optional(enumOf('none','proposal_only','improved','regressed','unconfirmed')),
    comparisons: optional(list(ref('EvaluationComparison'), 8)),
  }),
  ChangeResult: shape({
    executionScopeSha256:optional(digest),undoScopeSha256:optional(digest),
    outputVersion: { type: 'integer', const: 3 }, kind: property('change'), changeId: text,
    revision: digest, activeRevision: digest, activationVersion, project: text, path: text,
    origin: enumOf('check', 'skill', 'workspace', 'exploration'), baseline:optional(evaluationRef), goal: note, parents: optional(list(parent, 100)),
    lessonUses: optional(list(ref('LessonUse'), 8)),
    verification: optional(evaluationRef), beforeHash: nullableDigest, afterHash: digest, diff: text,
    edits:optional(list(shape({file:text,start:integer,next:integer,before:list(text,131072),after:list(text,131072)}),131072)),
    checkEvidence: optional(shape({ checkId: text, findingId: text })),
    status: enumOf('proposed','applying','applied','undoing','undone'), receiptId: optional(text), appliedAt:optional(note),
    files:list(shape({path:note,beforeHash:nullableDigest,afterHash:digest,written:bool}),8),treeSha256:digest,unverifiedPaths:optional(list(note,7)),
  }),
};

export const references = {actions:['check'], results:['AgentList','ModelList','EvaluationPlan', 'SkillEvaluation', 'CheckResult', 'EvaluationRun', 'EvaluationTrial', 'EvaluationComparison', 'ReflectionResult']};
export const records = ['EvaluationCase', 'CaseResult', 'TaskResult', 'LessonRevision'];
export const results = ['ChangeResult', 'LessonResult', 'TaskList', 'TaskResult', 'CaseResult'] as const;
