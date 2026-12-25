import type { OperationInput } from '../contracts.js';

// Only the listed flags are accepted. Required fields precede optional ones.
function route(action: OperationInput['action'], required: string, optional = '') {
  return {action, required:required.split(' ').filter(Boolean), optional:optional.split(' ').filter(Boolean)};
}
export const routes = {
  'case archive': route('case_archive', 'caseId revision', 'project'),
  'case create': route('case_save', 'title', 'project target caseType tags prompt files requires criteria blind probes inputMode fromTaskId fromEvaluationId fromRunId fromSkillEvaluationId source origin'),
  'case draft': route('case_draft', 'agent model target mode', 'project effort speed source fromEvaluationId fromRunId neighbors'),
  'case export': route('case_export', 'caseId revision destination', 'project'),
  'case inspect': route('case_get', 'caseId', 'project'),
  'case refresh': route('case_refresh', 'caseId revision', 'project inputMode'),
  'case search': route('case_list', '', 'project target tags caseType status'),
  'case update': route('case_update', 'caseId revision', 'project prompt files requires criteria blind probes inputMode title tags target'),
  'change apply': route('change_apply', 'changeId revision activationVersion', 'project verification reviewedTreeSha256 preview'),
  'change propose': route('propose', 'content', 'operationId project path expectedSha256 goal additionalFiles changeId activationVersion'),
  'change recheck': route('change_recheck', 'receiptId', 'project'),
  'change reselect': route('change_reselect', 'changeId revision activationVersion reason', 'project requestId verification'),
  'change review': route('change_review', 'changeId', 'project revision includeEdits'),
  'change undo': route('change_undo', 'receiptId', 'project'),
  'eval assessment': route('evaluation_assessment', 'reference'),
  'eval cancel': route('evaluation_cancel', 'evaluationId runId segmentId'),
  'eval pause': route('evaluation_pause', 'evaluationId runId segmentId'),
  'eval plan': route('evaluation_plan', 'agent model prompt criteria', 'changeId revision staticCheck operationId effectiveScope userFiles taskKey lessons effort speed reviewerAgent reviewerEffort reviewerSpeed reviewerModel files requires source blind trialTimeoutMs runTimeoutMs maxSessions maxAttempts mode baseline project target companions'),
  'eval rerun': route('evaluation_rerun', 'evaluationId', 'stepBudgetMs requestId'),
  'eval rescore': route('evaluation_rescore', 'reference', 'requestId'),
  'eval resume': route('evaluation_resume', 'evaluationId runId', 'stepBudgetMs continueToken requestId'),
  'eval run': route('evaluation_run', 'evaluationId', 'stepBudgetMs requestId'),
  'eval status': route('evaluation_status', 'evaluationId', 'runId'),
  'eval stop': route('evaluation_stop', 'evaluationId runId segmentId'),
  'explore cancel': route('exploration_cancel', 'baseline segmentId','planId'),
  'explore pause': route('exploration_pause', 'baseline segmentId','planId'),
  'explore status': route('exploration_status', 'baseline','planId'),
  'explore stop': route('exploration_stop', 'baseline segmentId','planId'),
  'explore submit': route('exploration_submit', 'baseline handoffId role result', 'project stepBudgetMs planId'),
  'improve plan': route('improvement_plan', 'agent model', 'mode project target companions staticCheck operationId effectiveScope userFiles taskKey lessons effort speed reviewerAgent reviewerEffort reviewerSpeed reviewerModel prompt files requires criteria source blind trialTimeoutMs runTimeoutMs maxSessions maxAttempts exploration caseId revision paths issue findings goal improverAgent improverEffort improverSpeed improverSource improverModel options currentRoles steps timeoutMs reuse reuseBaseline'),
  'improve resume': route('improvement_resume', 'explorationId segmentId', 'project stepBudgetMs continueToken handoffId result'),
  'improve start': route('improvement_start', '', 'stepBudgetMs timeoutMs project checkId findingId baseline requestId proposal planId'),
  'improve status': route('improvement_status', 'explorationId', 'project includeUsage'),
  'improve stop': route('improvement_stop', 'explorationId segmentId', 'project'),
  'lesson holdout': route('lesson_holdout', 'lesson control treatment', 'project'),
  'lesson propose': route('lesson_propose', 'agent target taskKey practice counterexample invalidWhen topic', 'operationId project reflectionId dependencies criterion previous source verification criterionId'),
  'lesson query': route('lesson_query', 'agent target taskKey', 'project basis'),
  'lesson suspend': route('lesson_suspend', 'lesson reason', 'project'),
  'reflection create': route('reflection', '', 'baseline planId attemptIds suggestion feedback reflectorAgent reflectorModel reflectorEffort reflectorSpeed verification alternatives project source agent model effort speed'),
  'reflection review': route('reflection_review', 'reflectionId'),
  'skill evaluate': route('skill_evaluate', 'changeId revision agent', 'effort speed files model cases descriptionOnly timeoutMs'),
  'suite cancel': route('suite_cancel', 'suiteRunId segmentId', 'project'),
  'suite pause': route('suite_pause', 'suiteRunId segmentId', 'project'),
  'suite plan': route('suite_plan', 'agent mode', 'project effort speed reviewerAgent reviewerEffort reviewerSpeed reviewerModel repetitions caseSettings model baselineModel candidateModel changeId revision target tags suiteId caseIds maxSessions trialTimeoutMs timeoutMs effectiveScope userFiles'),
  'suite resume': route('suite_resume', 'suiteRunId', 'project requestId stepBudgetMs continueToken'),
  'suite start': route('suite_run', 'suiteRunId', 'project requestId stepBudgetMs'),
  'suite summarize': route('suite_summarize', 'suiteRunId reduction', 'project'),
  'suite status': route('suite_status', 'suiteRunId', 'project'),
  'suite stop': route('suite_stop', 'suiteRunId segmentId', 'project'),
  'task read': route('task_read', 'taskId', 'project artifactId'),
  'task resolve': route('task_resolve', 'materials', 'project prompt agent sourceRef'),
} as const;

export const fieldKinds:Readonly<Record<string,string>> = {
  preview:'boolean',includeEdits:'boolean',
  current:'boolean',reply:'file',
  materials: 'file',
  tags: 'many',
  files: 'many', companions: 'many',
  requires: 'many',
  criteria: 'file',
  blind: 'file',
  probes: 'file',
  source: 'file',
  neighbors: 'many',
  repetitions: 'integer',
  caseSettings: 'file',
  caseIds: 'many',
  maxSessions: 'integer',
  timeoutMs: 'integer',
  userFiles: 'many',
  stepBudgetMs: 'integer',
  baseline: 'file',
  configurationAgents: 'many',
  agentVersions: 'file',
  requiredInstructions: 'many',
  generatedTargets: 'many',
  sourceSkillRoots: 'many',
  rules: 'many',
  task: 'file',
  candidate: 'file',
  expectedSha256: 'hash',
  content: 'text',
  additionalFiles: 'file',
  activationVersion: 'integer',
  verification: 'file',
  dependencies: 'many',
  criterion: 'file',
  previous: 'file',
  lesson: 'file',
  control: 'file',
  treatment: 'file',
  cases: 'file',
  descriptionOnly: 'boolean',
  staticCheck: 'file',
  lessons: 'file',
  trialTimeoutMs: 'integer',
  runTimeoutMs: 'integer',
  maxAttempts: 'integer',
  reuseBaseline: 'file',
  proposal: 'file',
  exploration: 'file',
  paths: 'many',
  issue: 'file',
  includeUsage: 'boolean',
  findings: 'file',
  options: 'file',
  currentRoles: 'many',
  steps: 'integer',
  result: 'file',
  attemptIds: 'many',
  suggestion: 'file',
  alternatives: 'file',
  reference: 'file',
};

export function subcommands(group:string) {
  return Object.keys(routes).filter(k=>k.startsWith(group+' '));
}
export function routeName(key:string):key is keyof typeof routes {
  return Object.hasOwn(routes,key);
}

const singular:Record<string,string> = {
  preview:'dry-run',
  paths:'path', companions:'companion', files:'input', rules:'rule', tags:'tag', configurationAgents:'agent', sourceSkillRoots:'skill-root',
  requiredInstructions:'instruction', generatedTargets:'generated-target', caseIds:'case', userFiles:'user-file',
  neighbors:'neighbor', dependencies:'dependency', currentRoles:'current-role', attemptIds:'attempt',
};
export function flag(key:string) {
  const name=singular[key]??key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase());
  return '--'+name+(['file','text'].includes(fieldKinds[key])?'-file':'');
}

export function detailCommand(action:OperationInput['action']) {
  const name=Object.keys(routes).find(key=>routeName(key)&&routes[key].action===action);
  if (!name) throw new Error('Unknown CLI route');
  return name.split(' ');
}

const task=['task','input','file'];
const criteria=[...task,'requires','target','name','artifact','artifact-sha256','check','expect','preserve'];
const run=['agent','model','reviewer-model','sessions','change','revision','repetitions','trial-timeout-ms'];
export const catalogCommands:Record<string,[number,string[],string[]?]>={
  'task list':[0,[]],'task import':[0,task],'task show':[1,[]],
  'case list':[0,['target']],'case show':[1,[]],'case save':[0,[...criteria,'from','run','from-task']],
  compare:[0,[...criteria.filter(k=>k!=='target'),...run,'case','suite','lesson','lesson-revision','task-key'],['apply-lesson']],
  'suite create':[1,['cases']],'suite run':[1,[...run,'timeout-ms']],'suite results':[1,[],['failed']],'suite diff':[2,[]],
  'lesson list':[0,[]],'lesson review':[1,['revision']],'lesson confirm':[1,['revision']],
  'lesson suggest':[0,['from','run','criterion','agent','source','task-key','topic','target','practice','invalid-when','counterexample']],
  'lesson test':[1,['revision','control','treatment']],
  report:[1,['run'],['usage','summary','tasks','diff','evidence','details','html']],
};
const planning=['--case','--agent','--model','--sessions','--executor-effort','--reviewer-agent','--reviewer-model','--reviewer-effort','--reviewer-speed'];
export const taskValues={
  agents:[],models:['--agent'],
  eval:[...planning,'--trial-timeout-ms','--timeout-ms','--suite','--repetitions'],
  improve:[...planning,'--baseline-file','--mode','--direction','--reuse','--correction','--task','--preserve','--method','--from','--from-issue','--improver-agent','--improver-effort','--improver-model','--steps','--strategy','--domain','--category'],
  status:['--run'],pause:['--run'],cancel:['--run'],stop:['--run'],resume:['--run','--step-budget-ms','--continue'],apply:['--revision','--activation-version','--evaluation','--run','--assessment'],undo:[],
};

const taskUsage=[
  "wombat improve GOAL [PATH …] --agent AGENT [--model MODEL]",
  "wombat improve --from D_REF:NUMBER",
  "wombat improve GOAL PATH --from-issue DIAGNOSIS_ID:ISSUE_ID --mode suggest --agent codex",
  "wombat agents",
  "wombat models --agent AGENT",
  "wombat eval CASE --agent AGENT --model MODEL [--sessions N] [--trial-timeout-ms MS] [--timeout-ms MS] [--executor-effort LEVEL] [--reviewer-agent AGENT] [--reviewer-model MODEL] [--reviewer-speed fast] [--reviewer-effort LEVEL] [--executor-fast] [--repetitions 1|3|5]",
  "wombat eval --suite SUITE_ID --agent AGENT --model MODEL [--sessions N] [--trial-timeout-ms MS] [--timeout-ms MS] [--executor-effort LEVEL] [--reviewer-agent AGENT] [--reviewer-model MODEL] [--reviewer-speed fast] [--reviewer-effort LEVEL] [--executor-fast]",
  "wombat improve --from CHECK_ID:FINDING_ID [--method rules]",
  "wombat improve GOAL [PATH …] --mode suggest [--preserve TEXT] [--correction FILE] [--task ID] [--improver-agent current|AGENT] [--improver-model MODEL]",
  "wombat improve [--method harness2] [--mode quick|full] [--direction invariant|domain-specific] [--reuse EXPLORATION_ID] [--from CHECK_ID:FINDING_ID] \"GOAL\" [PATH …] --case CASE_ID --agent AGENT --model MODEL [--executor-effort LEVEL] [--improver-agent AGENT|current] [--improver-model MODEL] [--improver-effort LEVEL] [--improver-fast] [--reviewer-agent AGENT] [--reviewer-model MODEL] [--reviewer-speed fast] [--reviewer-effort LEVEL] [--executor-fast] [--domain general|code|web|office] [--category CATEGORY] [--strategy sequential|parallel] [--steps K] [--sessions N]",
  "wombat status ID [--run RUN_ID] [--brief]",
  "wombat pause ID [--run RUN_ID]",
  "wombat cancel ID [--run RUN_ID]",
  "wombat stop ID [--run RUN_ID]",
  "wombat resume ID [--run RUN_ID] [--step-budget-ms MS] [--continue TOKEN]",
  "wombat apply C_REF [--dry-run]",
  "wombat undo U_REF [--dry-run]",
  "wombat apply CHANGE_ID --revision REVISION --activation-version VERSION [--evaluation ID --run RUN_ID --assessment ID]",
  "wombat undo RECEIPT_ID",
];

export function taskRoute(command:keyof typeof taskValues) {
  const planning=command==='eval'||command==='improve';
  const extra=planning?['--dry-run','--save-plan']:command==='apply'||command==='undo'?['--dry-run']:[];
  const fast=command==='improve'?['--executor-fast','--improver-fast']:command==='eval'?['--executor-fast']:[];
  const valued=command==='agents'||command==='models'?taskValues[command]:['--project','--fields',...taskValues[command]];
  const booleans=[...fast,...extra,...command==='status'?['--brief']:[]];
  const usage=taskUsage.filter(line=>line.split(' ')[1]===command);
  return {planning,fast,valued,booleans,usage};
}
