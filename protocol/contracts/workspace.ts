// Shared schemas build the public discriminated request and result unions.
const text = { type: 'string' };
const integer = { type: 'integer', minimum: 1, maximum: 1000000 };
const bool = { type: 'boolean' };
const optional = (schema: object) => ({ schema });
const list = (items: object, maxItems = 64) => ({ type: 'array', items, maxItems });
const digest = { type: 'string', pattern: '^[a-f0-9]{64}$' };
const nullableDigest = { anyOf: [digest, { type: 'null' }] };
const content = { type: 'string', maxLength: 131072 };
const note = { type: 'string', minLength: 1, maxLength: 512 };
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
const host = enumOf('codex', 'claude-code', 'dsh');
const status = enumOf('pass', 'issue', 'unconfirmed', 'not_applicable');
const count = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
const versions = shape({ codex: optional(text), 'claude-code': optional(text), dsh: optional(text) });
const scope = {
  project: text, cwd: optional(text), configurationHosts: optional(list(host, 3)), hostVersions: optional(versions),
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
const evaluationRef = shape({ evaluationId: text, runId: text, trialId: text });
const commandCriterion = shape({ id: note, purpose: enumOf('improve', 'preserve'),
  kind: property('command'), command: { type: 'string', minLength: 1, maxLength: 2048 } });
const artifactCriterion = shape({ id: note, purpose: enumOf('improve', 'preserve'),
  kind: property('artifact'), path: note, expectedSha256: optional(digest) });
const contentCriterion = shape({ id: note, purpose: enumOf('improve', 'preserve'),
  kind: property('content'), path: note, rubric: note });
const criteria = { type: 'array', minItems: 1, maxItems: 8, items: { oneOf: [commandCriterion, artifactCriterion, contentCriterion] } };
const trialTimeout = { type: 'integer', minimum: 1000, maximum: 120000 };
const runTimeout = { type: 'integer', minimum: 1000, maximum: 300000 };
const attemptsLimit = { type: 'integer', minimum: 1, maximum: 8 };
const discoveryState = enumOf('present', 'absent', 'unconfirmed');
const direction = enumOf('invariant','domain-specific');
const exploration = shape({
  goal: note, preserve: note, directions: { ...list(direction, 2), minItems: 1, uniqueItems: true },
  maxRounds: { type: 'integer', minimum: 1, maximum: 5 }, maxSessions: { type: 'integer', minimum: 1, maximum: 100 },
  timeoutMs: { type: 'integer', minimum: 1000, maximum: 1800000 },
});
const blind = shape({ path: note, dimensions: { ...list(note, 4), minItems: 1, uniqueItems: true } });
const source = shape({ path: note, line: optional(integer) });
const lessonRef = shape({ lessonId: note, revision: digest });
const lessonRefs = { ...list(lessonRef, 4), minItems: 1 };
const lessonScope = { project: text, host, target: note, taskKey: note };
const lessonKind = enumOf('convention','observation','holdout');
const lessonRule = { oneOf: [commandCriterion, artifactCriterion, contentCriterion] };
const lessonDraft = {
  ...lessonScope, reflectionId: optional(note), practice: note, counterexample: note, invalidWhen: note, topic: note,
  dependencies: optional(list(note, 8)), criterion: optional(lessonRule), previous: optional(lessonRef),
};
const taskPrompt = {type:'string',minLength:1,maxLength:8192};
const loading = enumOf('workspace','workspace+user');
const selection = { effectiveScope:optional(loading), userFiles:optional(list(note,8)) };
const mounted = list(shape({path:note,sha256:digest}),8);
const usage = shape({status:enumOf('observed','unavailable'),input:optional(count),cached:optional(count),
  output:optional(count),reasoning:optional(count),total:optional(count)});
const totals = shape({execution:usage, overhead:usage, baseline:optional(usage), candidate:optional(usage)});
const task = {
  ...selection,
  taskKey: optional(note), lessons: optional(lessonRefs),
  host, model: note, prompt: { type: 'string', minLength: 1, maxLength: 8192 }, files: optional(list(note, 32)), criteria,
  source: optional(source), blind: optional(blind), trialTimeoutMs: optional(trialTimeout),
  runTimeoutMs: optional(runTimeout), maxAttempts: optional(attemptsLimit),
};
const parent = shape({ changeId: text, revision: digest });
const roleAttempt = shape({ attemptId: text, usage:optional(usage),role: enumOf('drafter','proposer','grader','comparator','composer','reflector'),
  inputSha256: digest, status: enumOf('accepted','rejected'), reason: optional(text) });
// Up to 64 requests can interrupt a review. Keep the history plus one invalid-output retry.
const reviewAttempts = list(roleAttempt, 65);
const candidateChoice = shape({ changeId: text, revision: digest, direction: enumOf('invariant','domain-specific','combined'),
  parents: list(parent, 2), hypothesis: note, evidence: note, scope: note, counterexample: note,
  evaluationId: optional(text), verification: optional(evaluationRef), eligible: bool, reason: text });
const preference = enumOf('A','B','tie');
const recommendation = enumOf('baseline','candidate','tie');
const caseType = enumOf('task','skill_trigger');
const inputMode = enumOf('workspace_ref','frozen_fixture');
const tags = list(note,8);
const caseStatus = enumOf('active','archived');
const filter = {target:optional(note),tags:optional(tags),caseType:optional(caseType),status:optional(caseStatus)};
const details = {prompt:optional(taskPrompt),files:optional(list(note,32)),criteria:optional(criteria),
  blind:optional(blind),probes:optional(list(probeCase,24)),inputMode:optional(inputMode)};
const identity = {project:text,caseId:note,revision:digest};
const draftFields = {target:note,title:note,caseType,tags:optional(tags),...details};
const suiteMode = enumOf('regression','model_upgrade','harness_pruning');
const runKey = {project:text,suiteRunId:note};
const frame = {project:text,sessionId:optional(note)};
const summaryFields = {caseId:note,revision:digest,title:note,tags,caseType,target:note,status:caseStatus,
  health:enumOf('ready','stale'),stalePaths:list(text,36)};
const stats = list(shape({split:enumOf('development','holdout'),side:enumOf('baseline','candidate'),
  hits:count,misses:count,falseTriggers:count,correctNegatives:count,explicitLoads:count,unconfirmed:count}),4);
const reportKeys = {project:text,evaluationId:optional(note),runId:optional(note),changeId:optional(note),revision:optional(digest),
  skillEvaluationId:optional(note),suiteRunId:optional(note),baseline:optional(evaluationRef)};
const projectActions = [
  shape({action:property('case_save'),project:text,title:note,target:optional(note),caseType:optional(caseType),
    tags:optional(tags),...details,fromEvaluationId:optional(note),fromSkillEvaluationId:optional(note),
    source:optional(source),origin:optional(enumOf('manual','draft','correction'))}),
  shape({action:property('case_get'),project:text,caseId:note}),
  shape({action:property('case_list'),project:text,...filter}),
  shape({action:property('case_update'),...identity,...details,title:optional(note),tags:optional(tags),target:optional(note)}),
  shape({action:property('case_archive'),...identity}),
  shape({action:property('case_refresh'),...identity,inputMode:optional(inputMode)}),
  shape({action:property('case_export'),...identity,destination:text,confirmed:{const:true,type:'boolean'},redacted:shape(draftFields)}),
  shape({action:property('case_draft'),project:text,host,model:note,target:note,mode:enumOf('from_correction','from_skill'),
    source:optional(source),fromEvaluationId:optional(note),neighbors:optional(list(note,4))}),
  shape({action:property('suite_plan'),project:text,host,mode:suiteMode,model:optional(note),baselineModel:optional(note),
    candidateModel:optional(note),changeId:optional(note),revision:optional(digest),target:optional(note),tags:optional(tags),
    caseIds:optional(list(note)),maxSessions:optional(integer),timeoutMs:optional({type:'integer',minimum:1000,maximum:1800000}),...selection}),
  ...(['suite_run','suite_resume'] as const).map(action=>shape({action:property(action),...runKey,requestId:note})),
  shape({action:property('suite_status'),...runKey}),
  shape({action:property('report_render'),...reportKeys}),
  shape({action:property('agent_step'),...frame,host,model:optional(note),input:optional(taskPrompt),
    approveGateId:optional(note),rejectGateId:optional(note),continueToken:optional(note),branchFrom:optional(note),
    stepBudgetMs:optional({type:'integer',minimum:1,maximum:1800000})}),
  shape({action:property('agent_status'),project:text,sessionId:note}),
  shape({action:property('agent_sessions'),project:text}),
];
const projectResults = {
  EvaluationCase:shape({...identity,title:note,tags,caseType,target:note,status:caseStatus,
    origin:enumOf('manual','evaluation','skill_evaluation','correction','draft'),createdAt:text,updatedAt:text,
    provenance:optional(shape({evaluationId:optional(note),source:optional(source)})),targetExisted:bool,
    inputMode,inputs:list(shape({path:note,sha256:digest,executable:bool,fixtureKey:optional(digest)}),32),
    prompt:optional(taskPrompt),criteria:optional(criteria),blind:optional(blind),probes:optional(list(probeCase,24))}),
  CaseResult:shape({kind:property('case'),project:text,workspace:optional(text),cases:list(shape(summaryFields)),
    item:optional(ref('EvaluationCase')),draft:optional(shape(draftFields)),attempts:optional(list(roleAttempt,2)),
    gap:optional(text),exportPath:optional(text),hint:optional(text)}),
  SuiteRow:shape({caseId:note,revision:digest,title:note,target:note,caseType,status:enumOf('pending','running','completed','failed','skipped'),
    reason:optional(text),stalePaths:optional(list(text,36)),scopeSha256:digest,sessions:count,
    trials:optional(list(evaluationRef,2)),skillEvaluationIds:optional(list(note,2)),stats:optional(stats),
    comparisons:optional(list(ref('EvaluationComparison'),8)),criteria:optional(list(shape({criterionId:note,status:enumOf('pass','fail','unconfirmed')}),8)),
    usage:optional(totals)}),
  SuiteResult:shape({kind:property('suite'),...runKey,mode:suiteMode,host,models:list(note,2),effectiveScope:loading,
    userFiles:mounted,status:enumOf('planned','running','interrupted','completed','stopped'),reason:optional(text),
    rows:list(ref('SuiteRow')),estimatedSessions:count,maxSessions:count,sessions:count,timeoutMs:count,elapsedMs:count,
    usage:optional(totals),changeId:optional(note),revision:optional(digest)}),
  ReportResult:shape({kind:property('report'),...reportKeys,reportId:note,reportPath:optional(text),createdAt:text,gap:optional(text)}),
  AgentStepResult:shape({kind:property('agent'),...frame,status:enumOf('completed','awaiting_approval','in_progress'),
    reply:text,steps:list(text,10),nodeId:optional(note),sessions:optional(list(note)),continueToken:optional(note),
    pendingGate:optional(shape({gateId:note,sha256:digest,action:note,parameters:text,expiresAt:text,preview:text})),
    reportPath:optional(text)}),
};
export const workspaceActions = [
  ...projectActions,
  shape({ action: property('check'), ...scope }),
  shape({ action: property('recheck'), checkId: text, findingId: optional(text) }),
  shape({ action: property('check_findings'), checkId: text, findingId: optional(text),
    path: optional(text), rule: optional(text), status: optional(status) }),
  shape({ action: property('propose'), project: text, path: text, expectedSha256: nullableDigest, content, goal: note }),
  shape({ action: property('propose'), changeId: text, activationVersion, content }),
  shape({ action: property('change_review'), changeId: text, revision: optional(digest) }),
  shape({ action: property('change_reselect'), changeId: text, revision: digest, activationVersion, reason: note, requestId: note, verification: optional(evaluationRef) }),
  shape({ action: property('change_apply'), changeId: text, revision: digest, activationVersion, verification: optional(evaluationRef) }),
  shape({ action: property('change_undo'), receiptId: text }),
  shape({ action: property('change_recheck'), receiptId: text }),
  shape({ action: property('lesson_propose'), ...lessonDraft, source }),
  shape({ action: property('lesson_propose'), ...lessonDraft, verification: evaluationRef, criterionId: note }),
  shape({ action: property('lesson_confirm'), project: text, lesson: lessonRef }),
  shape({ action: property('lesson_suspend'), project: text, lesson: lessonRef, reason: note }),
  shape({ action: property('lesson_review'), project: text, lesson: lessonRef }),
  shape({ action: property('lesson_query'), ...lessonScope, basis: optional(lessonKind) }),
  shape({ action: property('lesson_holdout'), project: text, lesson: lessonRef, control: evaluationRef, treatment: evaluationRef }),
  shape({ action: property('skill_evaluate'), changeId: text, revision: digest, host,
    files: optional(list(text, 32)), model: optional(note), cases: optional(list(probeCase, 24)),
    descriptionOnly: optional(bool), timeoutMs: optional({ type: 'integer', minimum: 1000, maximum: 240000 }),
  }),
  shape({ action: property('evaluation_plan'), changeId: text, revision: digest, ...task,
    mode: optional(enumOf('compare', 'candidate')), baseline: optional(evaluationRef) }),
  shape({ action: property('evaluation_plan'), mode: property('baseline'), project: text, target: note,
    ...task, exploration: optional(exploration) }),
  shape({ action: property('exploration_run'), baseline: evaluationRef, requestId: note,
    startFrom: optional(evaluationRef), reason: optional(note) }),
  shape({ action: property('exploration_status'), baseline: evaluationRef }),
  shape({ action: property('reflection'), verification: evaluationRef, feedback: optional(note), alternatives: optional(list(evaluationRef, 14)) }),
  shape({ action: property('reflection_review'), reflectionId: note }),
  shape({ action: property('reflection'), project: text, source, host, model: note }),
  shape({ action: property('evaluation_run'), evaluationId: text, requestId: note }),
  shape({ action: property('evaluation_resume'), evaluationId: text, runId: text, requestId: note }),
  shape({ action: property('evaluation_rerun'), evaluationId: text, requestId: note }),
  shape({ action: property('evaluation_status'), evaluationId: text, runId: optional(text) }),
];

export const workspaceResultDefinitions = {
  ...projectResults,
  Evidence: shape({
    source: text, basis: enumOf('static', 'host_observation', 'execution'), fingerprint: optional(text),
    detail: text, line: optional(integer), column: optional(integer),
  }),
  Finding: shape({
    id: text, subject: text, rule: text, revision: text, host, hostVersion: optional(text), cwd: text,
    status, effect: enumOf('defect', 'advice', 'policy'),
    severity: enumOf('info', 'warning', 'error'), maturity: enumOf('static', 'documented', 'observed'),
    scope: enumOf('workspace', 'task'), message: text, evidence: list(ref('Evidence'), 12),
    changeId: optional(text), approval: optional(bool), causedBy: optional(text), evidenceOmitted: optional(count),
    previousStatus: optional(status),
    correspondence: optional(enumOf('matched', 'removed', 'new', 'unmatched', 'revision_changed', 'scope_changed')),
  }),
  CheckResult: shape({
    outputVersion: { type: 'integer', const: 2 }, kind: property('check'), checkId: text,
    project: text, cwd: text, configurationHosts: list(host, 3), hostVersions: versions,
    capabilities: list(shape({ host, discovery: bool, loadObservation: bool, isolatedExecution: bool }), 3),
    coverage: optional(shape({
      skillRoots: { type: 'array', items: shape({ host, path: text, origin: enumOf('host', 'source'),
        status: enumOf('scanned', 'absent', 'partial', 'unconfirmed') }) },
      readFiles: { type: 'array', items: text }, documents: { type: 'array', items: text },
      excluded: { type: 'array', items: shape({ path: text, reason: text }) }, limits: list(text, 16),
    })),
    findings: { type: 'array', items: ref('Finding') }, truncated: bool, previousCheckId: optional(text),
    changes: optional(shape({ new: count, resolved: count, removed: count, open: count, unmatched: count })),
    summary: optional(shape({
      reportPath: text,
      totals: shape({ pass: count, issue: count, unconfirmed: count, not_applicable: count }),
      matched: count, returned: count,
      coverage: shape({ skillRoots: count, readFiles: count, documents: count, excluded: count }),
    })),
  }),
  ExplorationResult: shape({
    kind: property('exploration'), outputVersion: { const: 1, type: 'integer' }, baseline: evaluationRef,
    budget: exploration, sessions: count, elapsedMs: count, status: enumOf('running','ready','stopped'),
    reason: optional(text), rounds: list(ref('ExplorationRound'), 5), recommended: list(evaluationRef, 15),
  }),
  ExplorationRound: shape({
    requestId: note, startFrom: optional(evaluationRef), reason: optional(note), attempts: list(roleAttempt, 8),
    candidates: list(candidateChoice, 3), gaps: list(text, 16),
    composition: optional(shape({ choice: enumOf('baseline','first','second','combine'), reason: note })),
  }),
  LessonUse: shape({
    lessonId: note, revision: digest, basis: lessonKind, effect: enumOf('criterion','component','practice'),
    criterionId: optional(note), sha256: optional(digest),
  }),
  Attribution: shape({
    changeId: text, revision: digest, target: text, beforeSha256: nullableDigest, afterSha256: digest,
    candidate: evaluationRef, baseline: optional(evaluationRef), parents: list(parent, 2),
    components: list(shape({ line: integer, sha256: digest, effect: enumOf('helpful','harmful','unchanged','unattributed') }), 64),
    observations: list(shape({ criterionId: note, effect: enumOf('helpful','harmful','unchanged','unattributed'),
      before: optional(ref('EvaluationCriterionResult')), after: ref('EvaluationCriterionResult') }), 8),
    isolated: bool, reason: optional(text), feedback: optional(note),
  }),
  LessonRevision: shape({
    lessonId: note, revision: digest, previous: optional(lessonRef), reflectionId: optional(note), basis: lessonKind,
    project: text, target: note, host, taskKey: note, topic: note, practice: note,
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
    lessons: list(ref('LessonRevision'), 16), conflicts: list(note, 16), gap: optional(text),
    impact: optional(enumOf('none','proposal_only','improved','regressed','unconfirmed')),
    comparisons: optional(list(ref('EvaluationComparison'), 8)),
  }),
  ReflectionResult: shape({
    kind: property('reflection'), outputVersion: { const: 1, type: 'integer' }, project: text,
    reflectionId: optional(note), host, alternatives: optional(list(ref('Attribution'), 14)),
    attribution: optional(ref('Attribution')), verification: optional(evaluationRef), source: optional(shape({ path: text, line: optional(integer), sha256: digest })),
    attempts: list(roleAttempt, 2), gap: optional(text),
    proposal: optional(shape({ observation: note, evidence: note, hypothesis: note, nextTest: note, limitation: note })),
  }),
  EvaluationResult: shape({
    kind: property('evaluation'), outputVersion: { const: 1, type: 'integer' },
    plan: ref('EvaluationPlan'), run: optional(ref('EvaluationRun')),
  }),
  EvaluationPlan: shape({
    reviewerModel:optional(note),effectiveScope:optional(loading),userFiles:optional(mounted),fixture:optional(shape({caseId:note,revision:digest})),
    evaluationId: text, changeId: optional(text), revision: optional(digest), activationVersion: optional(activationVersion), project: text, target: text,
    status: enumOf('ready','blocked'), capabilityGap: optional(text), createdAt: text,
    mode: enumOf('compare','candidate','baseline'), baseline: optional(evaluationRef),
    exploration: optional(exploration), blind: optional(blind), taskKey: optional(note),
    lessons: optional(lessonRefs), lessonUses: optional(list(ref('LessonUse'), 8)),
    host, model: text, hostVersion: optional(text), isolation: optional(digest),
    promptSha256: digest, snapshotSha256: digest, source: optional(shape({ path: text, line: optional(integer), sha256: digest })),
    inputs: list(shape({ path: text, sha256: digest, executable: bool }), 32), criteria,
    trialTimeoutMs: trialTimeout, runTimeoutMs: runTimeout, maxAttempts: attemptsLimit,
    specs: list(ref('TrialSpec'), 2),
  }),
  TrialSpec: shape({
    specId: text, variant: enumOf('baseline','candidate'), revision: optional(digest),
  }),
  EvaluationRun: shape({
    usage:optional(totals),
    runId: text, status: enumOf('running','completed','failed','cancelled','interrupted'),
    startedAt: text, elapsedMs: count, reason: optional(text), recoverable: optional(bool),
    trials: list(ref('EvaluationTrial'), 8), reusedTrialIds: list(text, 2), pendingSpecIds: list(text, 2),
    comparisons: list(ref('EvaluationComparison'), 8), candidate: optional(evaluationRef), baseline: optional(evaluationRef),
    attempts: optional(reviewAttempts),
    blind: optional(shape({ gap: optional(text), seal: optional(digest), results: list(shape({
      dimension: note, preference, favored: recommendation, reason: note, quoteA: note, quoteB: note,
    }), 4) })),
  }),
  EvaluationTrial: shape({
    usage:optional(usage),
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
    criterionId: text, status: enumOf('pass','fail','unconfirmed'), evidence: enumOf('command','artifact','complete_trace','insufficient','content'),
    quote: optional(note), gap: optional(note),
    itemIds: optional(list(text, 12)), artifactPath: optional(text), reason: text,
  }),
  EvaluationComparison: shape({
    criterionId: text, outcome: enumOf('improved','baseline_passed','preserved','regressed','criterion_failed','unconfirmed'),
    candidate: evaluationRef, baseline: evaluationRef,
  }),
  SkillEvaluation: shape({
    project:optional(text),
    stats:optional(stats),completed:optional(bool),
    kind: property('skill_evaluation'), evaluationId: text, changeId: text, revision: digest, host, hostVersion: optional(text),
    model: optional(text), reportPath: text, target: text, staticOnly: bool, descriptionOnly: bool,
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
    outputVersion: { type: 'integer', const: 3 }, kind: property('change'), changeId: text,
    revision: digest, activeRevision: digest, activationVersion, project: text, path: text,
    origin: enumOf('check', 'skill', 'exploration'), goal: note, parents: optional(list(parent, 2)),
    lessonUses: optional(list(ref('LessonUse'), 8)),
    verification: optional(evaluationRef), beforeHash: nullableDigest, afterHash: digest, diff: text,
    checkEvidence: optional(shape({ checkId: text, findingId: text })),
    status: enumOf('proposed', 'applied', 'undone'), receiptId: optional(text),
  }),
};
