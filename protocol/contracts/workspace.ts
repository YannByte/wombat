// Shared schemas build the internal command and result unions.
const text = { type: 'string' };
const integer = { type: 'integer', minimum: 1, maximum: 1000000 };
const bool = { type: 'boolean' };
const optional = (schema: object) => ({ schema });
const list = (items: object, maxItems = 64) => ({ type: 'array', items, maxItems });
const digest = { type: 'string', pattern: '^[a-f0-9]{64}$' };
const nullableDigest = { anyOf: [digest, { type: 'null' }] };
const content = { type: 'string', maxLength: 131072 };
const note = { type: 'string', minLength: 1, maxLength: 512 };
const operationId = optional({type:'string',pattern:'^[a-zA-Z0-9._:-]{1,128}$'});
const stepBudgetMs=optional({type:'integer',minimum:1,maximum:1800000});
const continueToken=optional(digest);
const activationVersion = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
const enumOf = (...values: string[]) => ({ type: 'string', enum: values });
const property = (value: string) => ({ type: 'string', const: value });
const ref = (name: string) => ({ $ref: '#/definitions/' + name });
const shape = (fields: Record<string, object>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.entries(fields).filter(([, value]) => !('schema' in value)).map(([name]) => name),
  properties: Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, 'schema' in value ? value.schema : value])),
});
const agent = enumOf('codex', 'claude-code', 'dsh', 'antigravity');
const status = enumOf('passed', 'issue', 'unconfirmed', 'not_applicable');
const count = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
const versions = shape({ codex: optional(text), 'claude-code': optional(text), dsh: optional(text), antigravity: optional(text) });
const scope = {
  project: text, cwd: optional(text), configurationAgents: optional(list(agent, 8)), agentVersions: optional(versions),
  requiredInstructions: optional(list(text, 16)), generatedTargets: optional(list(text, 32)),
  sourceSkillRoots: optional(list(text, 16)),
  rules: optional(list(text, 10)), evidenceFile: optional(text),
  task: optional(shape({ hook: optional(text), requiredOperation: optional(text), permissionLimit: optional(text) })),
};
const probeCase = shape({
  id: note, prompt: { type: 'string', minLength: 1, maxLength: 2048 },
  kind: enumOf('positive', 'negative', 'explicit'),
  split: optional(enumOf('development', 'holdout')),
});
const trialRef=shape({evaluationId:text,runId:text,trialId:text});
const evidenceRef=shape({evaluationId:text,runId:text,trialId:text,assessmentId:optional(digest)});
const evaluationRef = shape({ evaluationId: text, runId: text, trialId: text, assessmentId:digest });
const commandCriterion = shape({ id: note, purpose: enumOf('improve', 'preserve'), mandatory: optional(bool),
  kind: property('command'), command: { type: 'string', minLength: 1, maxLength: 2048 } });
const artifactCriterion = shape({ id: note, purpose: enumOf('improve', 'preserve'), mandatory: optional(bool),
  kind: property('artifact'), path: note, expectedSha256: optional(digest) });
const contentCriterion = shape({ id: note, purpose: enumOf('improve', 'preserve'), mandatory: optional(bool),
  kind: property('content'), path: note, rubric: note });
const criteria = { type: 'array', minItems: 1, maxItems: 8, items: { oneOf: [commandCriterion, artifactCriterion, contentCriterion] } };
const trialTimeout = { type: 'integer', minimum: 1000, maximum: 300000 };
const runTimeout = { type: 'integer', minimum: 1000, maximum: 1200000 };
const explorationTimeout = { type: 'integer', minimum: 1000, maximum: 3600000 };
const attemptsLimit = { type: 'integer', minimum: 1, maximum: 8 };
const discoveryState = enumOf('present', 'absent', 'unconfirmed');
const adviceSource=enumOf('current','isolated');
const attemptSource=enumOf('current','isolated','method');
const role={type:'string',pattern:'^[a-z][a-z0-9_.-]{0,63}$'};
const handoff=optional(shape({handoffId:digest,role,inputPath:text,baselinePath:text,contractPath:optional(text),contractSha256:optional(digest)}));
// Only the bound method interprets options, its checkpoint and attempt annotations.
const properties={type:'object',maxProperties:24,propertyNames:{type:'string',pattern:'^[a-zA-Z][a-zA-Z0-9_-]{0,63}$'}};
const methodData={...properties,additionalProperties:{oneOf:[note,list(note,100)]}};
const annotations={...properties,additionalProperties:note};
const editPaths=optional({...list(note,8),minItems:1,uniqueItems:true});
const editScope=optional(shape({
  source:enumOf('explicit','discovery'),sha256:digest,
  files:list(shape({path:note,components:list(note,8),trial:note,action:enumOf('create','edit','read'),reason:note}),8),
  dependencies:list(note,40),gaps:list(note,40),
}));
const methodPreview=optional(shape({editScope,mode:note,stop:note,deliverable:note,sessions:count,direction:optional(note)}));
const methodSettings={reuse:optional(digest),reuseBaseline:optional(evaluationRef),options:optional(methodData),currentRoles:optional({...list(role,16),uniqueItems:true})};
const parentLabels={...list(note,100),uniqueItems:true};
const steps=optional({type:'integer',minimum:1,maximum:50});
const reflectionProposal=shape({cue:note,practice:note,observation:note,evidence:note,hypothesis:note,nextTest:note,limitation:note});
const editObservations=list(shape({line:integer,evidence:note,delta:note,limitation:note}));
const reflectionAdvice={oneOf:[reflectionProposal,shape({noEntry:note,edits:optional(editObservations)})]};
const effort=optional({type:'string',pattern:'^[a-z][a-z0-9_-]{0,31}$'});
const generation={effort,speed:optional(property('fast'))};
const execution={...generation,reviewerAgent:optional(agent),reviewerEffort:effort,reviewerSpeed:generation.speed,reviewerModel:optional(note)};
const prerequisiteRef=shape({checkId:note,rules:{...list(note,32),minItems:1,uniqueItems:true}});
const issueRef=optional(shape({diagnosisId:note,issueId:digest}));
const findingRefs=optional({...list(shape({checkId:note,findingId:digest}),8),minItems:1});
const budgetFields = {
  ...methodSettings,steps,findings:findingRefs,issue:issueRef,deliveryChecks:optional(note),
  improverAgent:optional(agent),improverEffort:effort,improverSpeed:generation.speed,
  improverSource:optional(adviceSource),
  maxConcurrency:optional({type:'integer',minimum:1,maximum:100}),
  improverModel:optional(note),
  goal: note, preserve: note,
  maxSessions: { type: 'integer', minimum: 1, maximum: 100 },
  timeoutMs: explorationTimeout,
};
const exploration=shape(budgetFields);
const blind = shape({ path: note, dimensions: { ...list(note, 4), minItems: 1, uniqueItems: true } });
const source = shape({ path: note, line: optional(integer) });
const lessonRef = shape({ lessonId: note, revision: digest });
const lessonRefs = { ...list(lessonRef, 4), minItems: 1 };
const lessonScope = { project: text, agent, target: note, taskKey: note };
const lessonKind = enumOf('convention','observation','holdout');
const lessonRule = { oneOf: [commandCriterion, artifactCriterion, contentCriterion] };
const lessonDraft = {
  operationId, ...lessonScope, reflectionId: optional(note), practice: note, counterexample: note, invalidWhen: note, topic: note,
  dependencies: optional(list(note, 8)), criterion: optional(lessonRule), previous: optional(lessonRef),
};
const taskPrompt = {type:'string',minLength:1,maxLength:8192};
const loading = enumOf('workspace','workspace+user');
const requires=optional({...list({type:'string',pattern:'^[a-z][a-z0-9.-]{0,47}$'},16),uniqueItems:true});
const toolDiagnostics={environmentError:optional(text)};
const environment=shape({
  provider:note,revision:count,platform:note,arch:note,isolation:note,fingerprint:digest,
  permissions:shape({network:enumOf('none'),write:enumOf('trial-only')}),
  tools:list(shape({name:note,sha256:digest,version:note}),16),
});
const selection = { effectiveScope:optional(loading), userFiles:optional(list(note,8)) };
const mounted = list(shape({path:note,sha256:digest}),8);
const counters={input:optional(count),cached:optional(count),output:optional(count),reasoning:optional(count),total:optional(count)};
const usage = shape({status:enumOf('observed','unavailable'),...counters});
const aggregate = shape({status:enumOf('observed','unavailable'),...counters,observedSubtotal:optional(shape(counters))});
const totals = shape({execution:aggregate, overhead:aggregate, baseline:optional(aggregate), candidate:optional(aggregate)});
const companions=optional({...list(note,7),minItems:1,uniqueItems:true});
const task = {
  companions,
  staticCheck:optional(prerequisiteRef),
  operationId, ...selection,
  taskKey: optional(note), lessons: optional(lessonRefs), ...execution,
  agent, model: note, prompt: { type: 'string', minLength: 1, maxLength: 8192 }, files: optional(list(note, 128)), requires, criteria,
  source: optional(source), blind: optional(blind), trialTimeoutMs: optional(trialTimeout),
  runTimeoutMs: optional(runTimeout), maxSessions:optional(integer), maxAttempts: optional(attemptsLimit),
};
const parent = shape({ changeId: text, revision: digest });
const roleAttempt = shape({ elapsedMs:optional(count),ownerAttemptId:optional(note),evidenceReads:optional(list(note,128)),agent:optional(agent),model:optional(note),...generation,source:optional(adviceSource),outputSha256:optional(digest),attemptId: text, usage:optional(usage),role,
  inputSha256: digest, status: enumOf('accepted','rejected'), reason: optional(text) });
// Up to 64 requests can interrupt a review. Keep the history plus one invalid-output retry.
const reviewAttempts = list(ref('RoleAttempt'), 65);
const preference = enumOf('A','B','tie');
const recommendation = enumOf('baseline','candidate','tie');
const caseType = enumOf('task','skill_trigger');
const inputMode = enumOf('workspace_ref','frozen_fixture');
const tags = list(note,8);
const caseStatus = enumOf('active','archived');
const filter = {target:optional(note),tags:optional(tags),caseType:optional(caseType),status:optional(caseStatus)};
const details = {requires,prompt:optional(taskPrompt),files:optional(list(note,32)),criteria:optional(criteria),
  blind:optional(blind),probes:optional(list(probeCase,24)),inputMode:optional(inputMode)};
const identity = {project:text,caseId:note,revision:digest};
const draftFields = {target:note,title:note,caseType,tags:optional(tags),...details};
const repetitions={type:'integer',enum:[1,3,5]};
const purpose=enumOf('improve','preserve','observe');
const ratio={type:'number',minimum:0,maximum:1};
const tokenCounts={sessions:count,observed:count,input:optional(count),cached:optional(count),uncached:optional(count),
  output:optional(count),reasoning:optional(count),total:optional(count),cacheHitRate:optional(ratio)};
const tokenUsage=shape({total:shape(tokenCounts),roles:list(shape({role,...tokenCounts}),10000),
  currentSessionCalls:count,unattributedSessions:count});
const delta={type:'number',minimum:-1,maximum:1};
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
const suiteMode = enumOf('regression','model_upgrade','harness_pruning');
const runKey = {project:text,suiteRunId:note};
const summaryFields = {caseId:note,revision:digest,title:note,tags,caseType,target:note,status:caseStatus,
  health:enumOf('ready','stale'),stalePaths:list(text,36)};
const stats = list(shape({split:enumOf('development','holdout'),side:enumOf('baseline','candidate'),
  hits:count,misses:count,falseTriggers:count,correctNegatives:count,explicitLoads:count,unconfirmed:count}),4);
const materialRole=enumOf('input','trace','delivery','correction');
const selectedMaterial={path:note,role:materialRole,sha256:digest};
const taskKeys={project:text,taskId:note};
const projectActions = [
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
  shape({action:property('case_export'),...identity,destination:text,redacted:shape(draftFields)}),
  shape({action:property('case_draft'),project:text,agent,model:note,...generation,target:note,mode:enumOf('from_correction','from_skill'),
    source:optional(source),fromEvaluationId:optional(note),fromRunId:optional(note),neighbors:optional(list(note,4))}),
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
];
const runState=optional(ref('RunState'));
const capability=enumOf('evidence.read','evidence.correction','revision.register','check.recheck','evaluation.execute','evaluation.compare','agent.invoke');
const verification=shape({
  kind:enumOf('behavioral','static'),status:enumOf('pending','passed','failed','unverified','unchanged'),
  reason:note,attemptId:optional(note),reference:optional(evaluationRef),recheckId:optional(note),
});
const projectResults = {
  RunState:shape({
    id:note,parent:optional(shape({kind:enumOf('suite','exploration'),id:note})),
    status:enumOf('running','paused','completed','failed'),reason:optional(note),
    version:activationVersion,createdAt:text,updatedAt:text,continueToken,
    budget:shape({timeoutMs:count,maxSessions:count,steps:optional(count)}),
    usage:shape({elapsedMs:count,sessions:count,reserved:count,steps:optional(count)}),
  }),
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
  SuiteRow:shape({...toolDiagnostics,caseId:note,revision:digest,title:note,target:note,caseType,metric,purpose,repetitions,repetition:integer,threshold:ratio,
    pair:optional(shape({preference:optional(blindOutcome),before:optional(ratio),after:optional(ratio),failure:bool,regression:bool,
      incomparable:optional(bool),gap:optional(note)})),status:enumOf('pending','running','completed','failed','skipped'),
    reason:optional(text),stalePaths:optional(list(text,36)),scopeSha256:digest,sessions:count,minimumSessions:count,plannedChecks:count,
    children:optional(list(shape({evaluationId:note,allocated:count,spent:count,closed:bool}),2)),
    trials:optional(list(evaluationRef,2)),skillEvaluationIds:optional(list(note,2)),stats:optional(stats),
    comparisons:optional(list(ref('EvaluationComparison'),8)),criteria:optional(list(shape({criterionId:note,mandatory:optional(bool),status:enumOf('pass','fail','unconfirmed')}),8)),
    usage:optional(totals)}),
  SuiteResult:shape({runState,sourceSuiteRunId:optional(note),methodSha256:digest,interactionSha256:optional(digest),reduction,...execution,needs:shape({task:bool,skill:bool,content:bool,blind:bool}),kind:property('suite'),segmentId:optional(digest),assemblySha256:optional(digest),executionScopeSha256:optional(digest),...runKey,suite:optional(shape({id:note,revision:digest})),mode:suiteMode,agent,models:list(note,2),effectiveScope:loading,
    userFiles:mounted,status:enumOf('planned','running','interrupted','completed','stopped'),reason:optional(text),
    rows:list(ref('SuiteRow'),320),summary:optional(pairedSummary),estimatedSessions:count,maxSessions:count,sessions:count,trialTimeoutMs:optional(trialTimeout),timeoutMs:count,elapsedMs:count,
    usage:optional(totals),changeId:optional(note),revision:optional(digest)}),
};
export const workspaceActions = [
  shape({action:property('diagnose'),...scope,candidate:optional(parent),history:optional(note),
    sourceRefs:optional({...list(note,64),minItems:1}),model:optional(note),maxSessions:optional(integer)}),
  shape({action:property('diagnosis_issues'),project:text,diagnosisId:note,cursor:optional(note)}),
  shape({action:property('diagnosis_show'),project:text,diagnosisId:note,issueId:note,cursor:optional(note)}),
  shape({action:property('diagnosis_draft'),project:text,diagnosisId:note,issueId:note}),
  shape({action:property('diagnosis_recheck'),project:text,diagnosisId:note,issueId:optional(note)}),
  shape({action:property('agent_list')}),
  shape({action:property('model_list'),agent}),
  ...projectActions,
  shape({ action: property('check'), ...scope, candidate:optional(parent) }),
  shape({action:property('improvement_status'),project:text,explorationId:digest,includeUsage:optional(bool)}),
  shape({action:property('improvement_stop'),project:text,explorationId:digest,segmentId:digest}),
  shape({action:property('improvement_start'),project:text,proposal:shape({
    agent,target:note,paths:editPaths,goal:note,preserve:note,taskId:optional(note),source:optional(source),findings:findingRefs,issue:issueRef,options:methodData,
    improverSource:adviceSource,improverAgent:optional(agent),improverModel:optional(note),improverEffort:effort,
    improverSpeed:generation.speed,timeoutMs:explorationTimeout,maxSessions:count,requestId:note})}),
  shape({action:property('improvement_start'),stepBudgetMs,timeoutMs:optional(explorationTimeout),project:text,checkId:note,findingId:digest}),
  shape({action:property('improvement_resume'),project:text,explorationId:digest,segmentId:digest,stepBudgetMs,continueToken,handoffId:optional(digest),result:optional({type:'object',maxProperties:32,additionalProperties:true})}),
  shape({ action: property('recheck'), project:text, checkId: text, findingId: optional(text) }),
  shape({ action: property('check_findings'), project:text, checkId: text, findingId: optional(text),
    path: optional(text), rule: optional(text), status: optional(status) }),
  shape({ action: property('propose'), operationId, project: text, path: text, expectedSha256: nullableDigest, content, goal: note,
    additionalFiles:optional(list(shape({path:note,expectedSha256:nullableDigest,content}),7)) }),
  shape({ action: property('propose'), operationId, project: text, changeId: text, activationVersion, content }),
  shape({ action: property('change_review'), project: text, changeId: text, revision: optional(digest) }),
  shape({ action: property('change_reselect'), project: text, changeId: text, revision: digest, activationVersion, reason: note, requestId: note, verification: optional(evaluationRef) }),
  shape({ action: property('change_apply'), project: text, changeId: text, revision: digest, activationVersion, reviewedTreeSha256:optional(digest), verification: optional(evaluationRef) }),
  shape({ action: property('change_undo'), project: text, receiptId: text }),
  shape({ action: property('change_recheck'), project: text, receiptId: text }),
  shape({ action: property('lesson_propose'), ...lessonDraft, source }),
  shape({ action: property('lesson_propose'), ...lessonDraft, verification: evaluationRef, criterionId: note }),
  shape({ action: property('lesson_confirm'), project: text, lesson: lessonRef }),
  shape({ action: property('lesson_suspend'), project: text, lesson: lessonRef, reason: note }),
  shape({ action: property('lesson_review'), project: text, application:optional(shape({agent,model:note,target:note,taskKey:note,content})), lesson: shape({lessonId:note,revision:optional(digest)}) }),
  shape({ action: property('lesson_query'), ...lessonScope, basis: optional(lessonKind) }),
  shape({ action: property('lesson_holdout'), project: text, lesson: lessonRef, control: evaluationRef, treatment: evaluationRef }),
  shape({ action: property('skill_evaluate'), ...generation, changeId: text, revision: digest, agent,
    files: optional(list(text, 32)), model: optional(note), cases: optional(list(probeCase, 24)),
    descriptionOnly: optional(bool), timeoutMs: optional({ type: 'integer', minimum: 1000, maximum: 240000 }),
  }),
  shape({ action: property('evaluation_plan'), changeId: text, revision: digest, ...task,
    mode: optional(enumOf('compare', 'candidate')), baseline: optional(evaluationRef) }),
  shape({ action: property('evaluation_plan'), mode: property('baseline'), project: text, target: note,
    ...task }),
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
    suggestion:optional(reflectionAdvice),feedback:optional(note),reflectorAgent:optional(agent),
    reflectorModel:optional(note),reflectorEffort:effort,reflectorSpeed:generation.speed}),
  shape({ action: property('reflection'), suggestion:optional(reflectionAdvice), verification: evaluationRef,
    reflectorAgent:optional(agent),reflectorModel:optional(note),reflectorEffort:effort,reflectorSpeed:generation.speed,
    feedback: optional(note), alternatives: optional(list(evaluationRef, 14)) }),
  shape({ action: property('reflection_review'), reflectionId: note }),
  shape({ action: property('reflection'), suggestion:optional(reflectionAdvice), project: text, source, agent, model: note, ...generation }),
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

export const workspaceResultDefinitions = {
  AgentList:shape({kind:property('agents'),agents:list(shape({
    agent,availability:enumOf('available','unavailable','unknown'),
    login:optional(enumOf('signed_in','signed_out','api_key','gateway','unknown')),version:optional(note),gap:optional(note),
    capabilities:shape({harness:bool,trace:bool,models:bool,execution:bool,readOnly:bool,skill:bool}),
  }),8)}),
  ModelList:shape({kind:property('models'),agent,gap:optional(note),models:list(shape({
    model:note,efforts:list(note,32),fast:enumOf('supported','unsupported','unknown'),
  }),1024)}),
  AgentId:agent, RoleAttempt:roleAttempt,
  ...projectResults,
  Evidence: shape({
    source: text, basis: enumOf('static', 'agent_observation', 'execution'), fingerprint: optional(text),
    detail: text, line: optional(integer), column: optional(integer),
  }),
  Finding: shape({
    id: text, subject: text, rule: text, revision: text, agent:ref('AgentId'), agentVersion: optional(text), cwd: text,
    status, effect: enumOf('defect', 'advice', 'policy'),
    severity: enumOf('info', 'warning', 'error'), maturity: enumOf('static', 'documented', 'observed'),
    scope: enumOf('workspace', 'task'), message: text, evidence: list(ref('Evidence'), 12),
    repairable: optional(bool), approval: optional(bool), causedBy: optional(text), evidenceOmitted: optional(count),
    previousStatus: optional(status),
    correspondence: optional(enumOf('matched', 'removed', 'new', 'unmatched', 'revision_changed', 'scope_changed')),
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
  ImprovementResult:shape({
    kind:property('improvement'),tokenUsage:optional(tokenUsage),project:text,method:note,methodRevision:note,explorationId:digest,assemblySha256:digest,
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
  DiagnosisResult: shape({
    kind:property('diagnosis'),diagnosisId:note,checkId:note,check:optional(ref('CheckResult')),
    scope:list(shape({agent,window:bool})),
    taxonomy:note,program:note,partial:bool,gaps:list(note,256),total:count,returned:count,truncated:bool,
    cursor:optional(note),additionalCritical:count,affectedTasks:count,
    coverage:list(shape({layer:note,staticRules:list(note),historySteps:count,attributed:count}),7),
    history:shape({status:enumOf('not_requested','unavailable','empty','partial','observed'),agent:optional(agent),
      from:optional(note),until:optional(note),zone:optional(note),completed:count,excerpts:count,trials:optional(count),
      tasks:list(shape({execution:digest,source:digest,version:digest,ended:optional(note),outcome:note,steps:count,unconfirmedFailures:count,trial:optional(bool),task:optional(digest),gaps:list(note)}),2048),
      outcomes:list(shape({outcome:note,tasks:count})),excluded:list(shape({reason:note,count}))}),
    analysis:shape({model:optional(note),sessions:count,status:enumOf('not_requested','partial','completed'),
      attempts:list(ref('RoleAttempt'),100),uncovered:list(note,2048)}),
    issues:list(ref('DiagnosisIssue'),100000),details:optional(list(ref('DiagnosisDetail'),2048)),
    draft:optional(shape({prompt:optional(note),representative:note,materials:list(note),criteria:list(note),
      counterexamples:list(note,2048),missing:list(note),verified:bool})),
  }),
  DiagnosisIssue:shape({id:note,title:text,verificationAction:optional(note),
    location:optional(shape({source:text,line:optional(integer)})),recovered:count,unresolved:count,severity:enumOf('unknown','low','medium','high'),basis:note,
    findingId:optional(note),rule:optional(note),repairable:optional(bool),diagnoses:list(note,2048),
    flaws:list(shape({id:note,mechanism:note,diagnoses:list(note,2048),layers:list(note),tasks:count,evidence:list(note,2048)}),2048),
    affected:count,retries:count,comparable:optional(count),inconclusive:count,counterexamples:list(note,2048),
    gaps:list(note),next:list(enumOf('diagnosis_show','diagnosis_draft','improvement_start')),durationMs:optional(count),tokens:optional(count)}),
  DiagnosisDetail:shape({id:note,execution:note,source:digest,version:digest,ended:optional(note),outcome:note,
    expectation:note,observation:note,evidence:list(note,512),recovery:list(note,512),gaps:list(note),
    candidates:list(note,512),responsible:list(note,512),counterevidence:list(note,512),test:note,
    responsibilities:optional(list(shape({layer:note,anchor:digest,steps:list(note,512),mechanism:note,reason:note,defect:optional(note)}),224)),
    reason:optional(note),mechanism:optional(note),anchor:optional(note),defect:optional(note),confidence:optional(note),
    layers:list(note),steps:list(shape({id:note,action:note,verdict:optional(note),criterion:optional(digest),callCount:optional(count),usageRef:optional(digest),
      calls:optional(list(shape({id:digest,action:note,locations:list(note,512),result:note,transport:optional(note),
        acknowledgement:bool,exit:optional({type:'integer',minimum:Number.MIN_SAFE_INTEGER,maximum:Number.MAX_SAFE_INTEGER})}),512)),
      anchors:optional(list(shape({asset:digest,version:digest,location:digest,role:note}),512)),locations:list(note,512),status:note,
      started:optional(note),ended:optional(note),directory:optional(digest),transport:optional(note),
      effects:optional(list(shape({target:digest,before:optional(digest),after:optional(digest),status:note,scope:digest}),512)),
      result:note,effect:note,candidates:list(note),durationMs:optional(count),tokens:optional(count)}),512),
    links:list(shape({from:note,to:note,family:note,basis:note}),4096)}),
  CheckResult: shape({
    candidate:optional(parent),assemblySha256:digest, factsSha256:digest, harnesses:optional(list(ref('Harness'),8)),
    outputVersion: { type: 'integer', const: 2 }, kind: property('check'), checkId: text,
    project: text, cwd: text, configurationAgents: list(agent, 8), agentVersions: versions,
    capabilities: list(shape({ agent, discovery: bool, loadObservation: bool, isolatedExecution: bool }), 8),
    coverage: optional(shape({
      skillRoots: { type: 'array', items: shape({ agent, path: text, origin: enumOf('agent', 'source'),
        status: enumOf('scanned', 'absent', 'partial', 'unconfirmed') }) },
      readFiles: { type: 'array', items: text }, documents: { type: 'array', items: text },
      excluded: { type: 'array', items: shape({ path: text, reason: text }) }, limits: list(text, 16),
    })),
    findings: { type: 'array', items: ref('Finding') }, truncated: bool, previousCheckId: optional(text),
    incomparable:optional(list(note)),changes: optional(shape({ new: count, resolved: count, removed: count, open: count, unmatched: count })),
    summary: optional(shape({
      reportPath: text,
      totals: shape({ passed: count, issue: count, unconfirmed: count, not_applicable: count }),
      matched: count, returned: count,
      coverage: shape({ skillRoots: count, readFiles: count, documents: count, excluded: count }),
    })),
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
  ReflectionResult: shape({
    exploration:optional(shape({explorationId:digest,baseline:evaluationRef,seal:digest,reason:note,
      attempts:list(shape({attemptId:note,trial:trialRef,revision:optional(parent),selected:bool,
        components:list(shape({line:integer,sha256:digest}),64)}),15)})),
    origin:optional(adviceSource),
    kind: property('reflection'), outputVersion: { const: 1, type: 'integer' }, project: text,
    reflectionId: optional(note), agent, reflectorAgent:optional(agent), alternatives: optional(list(ref('Attribution'), 14)),
    attribution: optional(ref('Attribution')), verification: optional(evaluationRef), source: optional(shape({ path: text, line: optional(integer), sha256: digest })),
    attempts: list(ref('RoleAttempt'), 2), gap: optional(text),
    proposal:optional(reflectionProposal),noEntry:optional(note),edits:optional(editObservations),
  }),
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
    improvement:optional(shape({method:note,methodRevision:note,capabilities:{...list(capability,7),uniqueItems:true},
      reuseBaseline:optional(evaluationRef),reuseProposal:optional(digest),preview:methodPreview,
      estimate:shape({sessions:count}),verification:enumOf('behavioral','static','proposal'),deliveryRoles:parentLabels,sessions:{...list(role,16),uniqueItems:true},budget:exploration,sessionBinding:optional(digest),improverGap:optional(note),assemblySha256:digest})),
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
      id: text, promptSha256: digest, kind: enumOf('positive', 'negative', 'explicit'), split: optional(enumOf('development', 'holdout')),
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
  ChangeResult: shape({
    executionScopeSha256:optional(digest),undoScopeSha256:optional(digest),
    outputVersion: { type: 'integer', const: 3 }, kind: property('change'), changeId: text,
    revision: digest, activeRevision: digest, activationVersion, project: text, path: text,
    origin: enumOf('check', 'skill', 'workspace', 'exploration'), baseline:optional(evaluationRef), goal: note, parents: optional(list(parent, 100)),
    lessonUses: optional(list(ref('LessonUse'), 8)),
    verification: optional(evaluationRef), beforeHash: nullableDigest, afterHash: digest, diff: text,
    checkEvidence: optional(shape({ checkId: text, findingId: text })),
    status: enumOf('proposed','applying','applied','undoing','undone'), receiptId: optional(text),
    files:list(shape({path:note,beforeHash:nullableDigest,afterHash:digest,written:bool}),8),treeSha256:digest,unverifiedPaths:optional(list(note,7)),
  }),
};
