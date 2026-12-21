import {detailCommand,flag} from '../routes.js';
import { matchingCases } from '@wombat/workspace';
import { localStorage } from '@wombat/storage';
import { improverProfile,improvementBudget } from '@wombat/improvement';
import { reviewer,evaluationBudget,executionStatus,outcomes,uuid } from '@wombat/evaluation';
import { type Result } from '@wombat/runtime';
import { CoreError, type AgentId, type OperationInput, type HarnessResult } from '@wombat/protocol';
import { t } from '@wombat/protocol/locale';
import type { QueryOptions } from './query-options.js';
import {randomUUID} from 'node:crypto';
import { providers,currentAgent, isAgent, supportsTaskExecution } from './agents.js';
import { withHarness } from './harness.js';

export type Command=keyof typeof import('../routes.js').taskValues;
export type Options={
  reuseBaseline?:Extract<HarnessResult,{kind:'exploration'}>['baseline'];mode?:string;direction?:string;reuse?:string;taskId?:string;correction?:string;preserve?:string;method?:string; issue?:{diagnosisId:string;issueId:string}; finding?:{checkId:string;findingId:string};
  project:string; value?:string; agent?:string; model?:string; caseId?:string; suite?:string; paths?:string[];
  improverAgent?:string;reviewerAgent?:string;improverSpeed?:string;reviewerSpeed?:string;
  effort?:string;reviewerEffort?:string;improverEffort?:string;speed?:string;
  improverSource?:string; improverModel?:string; reviewerModel?:string; steps?:number; domain?:string; category?:string; strategy?:'sequential'|'parallel'; sessions?:number; repetitions?:number; trialTimeoutMs?:number; timeoutMs?:number;
  stepBudgetMs?:number; continueToken?:string; runId?:string; evaluationId?:string; assessmentId?:string; revision?:string; activationVersion?:number;
};

const invalid=()=>new CoreError('INVALID_ARGUMENT','Invalid command or workspace scope.');
const wait=(summary:string,operation:string):Result<never>=>({status:'waiting',summary,next:{operation,arguments:operation==='case.list'?undefined:['--help']}});
const status=(id:string,state:string)=>state==='STEP_BUDGET_TOO_SMALL'?t('cli.task.shortStep',{id}):
  state==='STEP_BUDGET'?t('cli.task.yielded',{id}):t('cli.task.state',{id,state});
const next=(id:string,continueToken?:string,runId?:string)=>({operation:'resume',id,continueToken,runId});
function submit(handoff:NonNullable<Extract<HarnessResult,{kind:'exploration'}>['handoff']>,planId?:string) {
  const [action,verb]=detailCommand('exploration_submit');
  const {handoffId,role,baselinePath}=handoff;
  return {operation:action+'.'+verb,id:handoffId,arguments:[verb,...planId?[flag('planId'),planId]:[],flag('baseline'),baselinePath,
    flag('handoffId'),handoffId,flag('role'),role,flag('result'),'RESULT.json'],requiredInputs:[flag('result')]};
}
const display=({agent,model,effort,speed}:{agent?:AgentId;model:string;effort?:string;speed?:string})=>
  [agent,model,effort,speed].filter(Boolean).join(' · ');
function modeSummary(preview:Extract<HarnessResult,{kind:'improvement'}>['preview']) {
  if (!preview) return '';
  const scope=preview.editScope;
  const mode=t('cli.task.mode',{mode:preview.mode,stop:preview.stop,direction:preview.direction??'INV + DOM',
    deliverable:preview.deliverable,sessions:String(preview.sessions)});
  if (!scope) return mode;
  const reasons:Record<string,string>={
    entry:t('cli.scope.entry'),dependency:t('cli.scope.dependency'),explicit:t('cli.scope.explicit'),
    finding:t('cli.scope.finding'),goal:t('cli.scope.goal'),component:t('cli.scope.component'),
  };
  return [mode,t('cli.task.scope',{source:scope.source}),
    ...scope.files.map(f=>'  '+f.action+' '+f.path+' · '+f.components.join(', ')+' · '+(reasons[f.reason]??f.reason)+' · '+f.trial),
    ...scope.dependencies.length?[t('cli.task.dependencies',{paths:scope.dependencies.join(', ')})]:[],
    ...scope.gaps.map(gap=>gap.startsWith('CONTEXT_DEPENDENCY limit ')?t('cli.dependency.contextLimit'):
      gap.startsWith('CONTEXT_DEPENDENCY ')?t('cli.dependency.context',{gap}):gap)].join('\n');
}
function preview(value: Extract<HarnessResult,{kind:'evaluation'|'suite'}>) {
  if (value.kind==='suite') {
    const rows=[...new Map(value.rows.map(row=>[row.caseId,row])).values()];
    const summary=t('cli.task.suite',{cases:rows.map(row=>row.title+' × '+row.repetitions).join(', '),
      agent:value.agent,models:value.models.map(model=>display({model,effort:value.effort,speed:value.speed})).join(', '),sessions:String(value.maxSessions),trialSeconds:String((value.trialTimeoutMs??30000)/1000),seconds:String(value.timeoutMs/1000)});
    const profile=reviewer({...value,model:value.models[0]});
    return value.needs?.content||value.needs?.blind?summary+'\n'+t('cli.task.reviewer',{model:display(profile)}):summary;
  }
  const {plan}=value;
  const limits=value.improvement?.budget;
  if (!limits) return [plan.target,display(plan),plan.changeId,plan.revision,
    plan.reviews?.content? t('cli.task.reviewer',{model:display(reviewer(plan))}):undefined,
    ...plan.criteria.filter(rule=>rule.kind==='content').map(rule=>rule.path)].filter(Boolean).join(' · ');
  const domain=[limits.options?.domain,limits.options?.category].filter(Boolean).join(' / ');
  const overview=t('cli.task.plan',{domain,goal:limits.goal,preserve:limits.preserve,target:(value.improvement?.preview?.editScope?.files.filter(f=>f.action!=='read').map(f=>f.path)??[plan.target,...plan.companions??[]]).join(", "),agent:plan.agent,
    model:display({model:plan.model,effort:plan.effort,speed:plan.speed}),proposer:limits.improverSource==='current'?t('cli.task.current'):display(improverProfile({...plan,exploration:limits})),reviewer:plan.reviews?.content||plan.reviews?.blind?display(reviewer(plan)):t('cli.task.deterministic'),
    strategy:String(limits.options?.strategy??'control'),steps:String(limits.steps??0),sessions:String(limits.maxSessions),seconds:String(limits.timeoutMs/1000)});
  if (value.improvement?.improverGap) return overview+'\n'+t('cli.task.improverGap',{agent:limits.improverAgent??plan.agent});
  return [modeSummary(value.improvement?.preview),overview].filter(Boolean).join('\n');
}
export const action=(value:HarnessResult):Result<HarnessResult>=>{
  const result=present(value);
  if (value.kind==='suite'||value.kind==='evaluation') {
    const budget=value.kind==='evaluation'&&value.improvement?improvementBudget(value,value.improvement):evaluationBudget(value);
    result.summary+='\n'+t('cli.native.budget',{minimum:String(budget.minimum??'N/A'),estimated:String(budget.estimated),allowed:String(budget.allowed)});
    if (budget.warning) result.summary+='\n'+t('cli.native.short');
    const stats=outcomes(value);
    result.summary+='\n'+t('cli.native.coverage',{unit:stats.unit==='criterion'?t('cli.native.criterion'):stats.unit==='probe'?t('cli.native.probe'):t('cli.native.mixed'),executed:String(stats.executed),planned:String(stats.planned),
      execution:stats.execution,verdict:stats.verdict,conclusive:String(stats.conclusive),unknown:String(stats.unconfirmed),
      rate:stats.passRate===null?'N/A':Math.round(100*stats.passRate)+'%'});
    Object.assign(result,{budget});
  }
  return result;
};

// Keep identifiers, settings and evidence references on the task surface.
// Raw trials, prompts and reviewer exchanges are retrieved separately.
export function summarize(result:Result<unknown>,brief=false):Result<unknown> {
  const value=result.data as HarnessResult|undefined;
  if (!value||typeof value!=='object'||!('kind' in value)) return result;
  const issueGap='ISSUE_REPRODUCTION_UNVERIFIED';
  const unverified=value.kind==='exploration'&&value.batches.some(b=>b.gaps.includes(issueGap));
  const issueStatus=unverified?{gaps:[issueGap]}:{};
  const warning=unverified?'\n'+t('cli.diagnosis.unverified'):'';
  if (brief) {
    const evaluation=value.kind==='evaluation'?value:undefined;
    const id=evaluation?.plan.evaluationId??(value.kind==='suite'?value.suiteRunId:'explorationId' in value?value.explorationId:undefined);
    const state=evaluation?.run?.status??('status' in value?value.status:evaluation?.plan.status);
    const reason=evaluation?.run?.reason??('reason' in value?value.reason:evaluation?.plan.environmentError??evaluation?.plan.capabilityGap);
    const coverage=value.kind==='suite'||value.kind==='evaluation'?outcomes(value):undefined;
    return {...result,summary:result.summary.split('\n')[0]+warning,data:{...issueStatus,id,state,reason,runId:evaluation?.run?.runId,handoff:'handoff' in value?value.handoff:undefined,outcomes:coverage}};
  }
  if (value.kind==='evaluation') {
    const {plan,run,improvement}=value;
    const {criteria,inputs,userFiles,staticCheck,...settings}=plan;
    const data={kind:value.kind,plan:{...settings,inputs:inputs.map(i=>i.path),userFiles:userFiles?.map(i=>i.path),
      criteria:criteria.map(({id,purpose,kind,mandatory})=>({id,purpose,kind,mandatory}))},
      improvement,run:run&&{runId:run.runId,status:run.status,reason:run.reason,recoverable:run.recoverable,usage:run.usage,sessions:run.sessions,elapsedMs:run.elapsedMs,
        runState:run.runState,baseline:run.baseline,candidate:run.candidate,reusedTrialIds:run.reusedTrialIds,
        comparisons:run.comparisons.map(({criterionId,outcome})=>({criterionId,outcome}))},outcomes:outcomes(value)};
    return {...result,data};
  }
  if (value.kind==='suite') {
    const {rows,...settings}=value;
    return {...result,data:{...settings,outcomes:outcomes(value),rows:rows.slice(0,20).map(
      ({caseId,title,revision,status,reason,environmentError,repetition,repetitions})=>
        ({caseId,title,revision,status,reason,environmentError,repetition,repetitions})),
      omitted:Math.max(0,rows.length-20)}};
  }
  if (value.kind==='exploration') {
    const {batches,...summary}=value;
    return {...result,summary:result.summary+warning,data:{...summary,...issueStatus,batches:batches.length}};
  }
  if (value.kind==='improvement') {
    if (value.preview?.direction) return result;
    const {attempts,...summary}=value;
    return {...result,data:{...summary,attempts:attempts.length}};
  }
  return result;
}
function terminalStatus(value:Extract<HarnessResult,{kind:'suite'|'evaluation'}>):Result<unknown>['status'] {
  const execution=executionStatus(value);
  if (execution==='blocked'||execution==='partial'||execution==='failed') return execution;
  const state=value.kind==='suite'?value.runState:value.run?.runState;
  return state?.status==='failed'?'failed':'completed';
}

export const present=(value:HarnessResult):Result<HarnessResult>=>{
  switch (value.kind) {
    case 'change': return {status:'completed',summary:status(value.receiptId??value.changeId,value.status),data:value};
    case 'suite': {
      const pending=value.status==='planned'||value.status==='interrupted';
      const state=value.runState;
      const issue=value.rows.find(row=>row.status==='failed'||row.status==='skipped');
      return {status:state?.continueToken||value.status==='running'?'in_progress':pending&&value.reason!=='EVALUATION_TIMEOUT'?'waiting':terminalStatus(value),
        summary:[status(value.suiteRunId,value.reason??issue?.reason??value.status),issue?.environmentError,preview(value)].filter(Boolean).join('\n'),data:value,...pending?{next:next(value.suiteRunId,state?.continueToken)}:{}};
    }
    case 'evaluation': {
      const {plan,run}=value;
      const pending=!run&&plan.status==='ready'||run?.recoverable;
      const state=run?.runState;
      return {status:state?.continueToken||run?.status==='running'?'in_progress':pending && run?.status!=='failed'?'waiting':terminalStatus(value),
        summary:[status(plan.evaluationId,run?.reason??run?.status??plan.environmentError??plan.capabilityGap??plan.status),preview(value)].filter(Boolean).join('\n'),
        data:value,...pending?{next:next(plan.evaluationId,state?.continueToken,run?.runId)}:{}};
    }
    case 'improvement':return {
      status:value.runState?.continueToken||value.status==='running'?'in_progress':
        value.runState?.status==='failed'?'failed':value.status==='stopped'?'completed':'waiting',
      summary:value.handoff?t('cli.task.advice',{file:value.handoff.inputPath}):
        [modeSummary(value.preview),status(value.explorationId,[value.reason??value.status,value.verification?.status,value.verification?.reason].filter(Boolean).join(' · ')),
          ...value.decision==='review'&&value.preview?value.attempts.flatMap(a=>[a.reason,a.metadata?.counterexample]):[],
          ...value.gaps,
          ...value.observations?.map(row=>row.criterionId+' · '+row.before+' → '+row.after+' · '+row.outcome)??[],
          ...value.candidates.map(c=>'wombat change review --change-id '+c.changeId+' --revision '+c.revision),
          ...value.selection?.artifacts.map(a=>a.path+' → '+(a.storedPath??a.sha256))??[]].join('\n'),data:value,
      ...value.handoff?{next:'proposalId' in value.source?{operation:'improve.resume',arguments:['resume','--exploration-id',value.explorationId,
        '--segment-id',value.segmentId!,'--handoff-id',value.handoff.handoffId,'--result-file','RESULT.json'],requiredInputs:['--result-file']}:
        submit(value.handoff,'planId' in value.source?value.source.planId:undefined)}:
        value.status==='paused'||value.status==='ready'?{next:next(value.explorationId,value.runState?.continueToken)}:{},
    };
    case 'exploration':return {status:value.runState?.continueToken||value.status==='running'?'in_progress':
      value.runState?.status==='failed'?'failed':value.status==='stopped'?'completed':'waiting',
      summary:value.handoff?t('cli.task.advice',{file:value.handoff.inputPath}):status(value.explorationId,value.reason??value.status),data:value,
      ...value.handoff?{next:submit(value.handoff,value.planId)}:
        ['ready','paused'].includes(value.status)?{next:next(value.segmentId?value.explorationId:value.planId??value.baseline.evaluationId,value.runState?.continueToken,value.segmentId||value.planId?undefined:value.baseline.runId)}:{}};
    default:throw invalid();
  }
};

function product(id?:string):AgentId|undefined {
  if (id===undefined||isAgent(id)) return id;
  throw invalid();
}
function tier(value?:string) {
  if (value===undefined||value==='fast') return value;
  throw invalid();
}

export async function workspaceCommand(command:Command,options:Options,query:QueryOptions):Promise<Result<unknown>> {
  return withHarness(query,({call,lookupPlan})=>executeCommand(command,options,call,lookupPlan));
}

async function executeCommand(command:Command,options:Options,call:(request:OperationInput)=>Promise<HarnessResult>,
  lookupPlan:(id:string)=>Promise<{project:string}>):Promise<Result<unknown>> {
  if (command==='agents') {
    const data=await call({action:'agent_list'});
    if (data.kind!=='agents') throw invalid();
    const summary=data.agents.map(item=>[
      item.agent,item.availability,item.version,item.login,
      Object.entries(item.capabilities).filter(([,enabled])=>enabled).map(([name])=>name).join(', '),item.gap,
    ].filter(Boolean).join(' · ')).join('\n');
    return {status:'completed',summary,data};
  }
  if (command==='models') {
    const agent=product(options.agent);
    if (!agent) throw invalid();
    const data=await call({action:'model_list',agent});
    if (data.kind!=='models') throw invalid();
    const summary=data.gap??data.models.map(item=>[item.model,item.efforts.join(', '),'Fast '+item.fast].join(' · ')).join('\n');
    return {status:data.gap?'waiting':'completed',summary,data};
  }
  const storage=localStorage();
  const project=storage.entry.files.projectRoot(options.project);
  const {value,model,caseId,suite,runId,stepBudgetMs,continueToken}=options;
  if (continueToken!==undefined && (command!=='resume'||!/^[a-f0-9]{64}$/.test(continueToken))) throw invalid();
  // A stale token can read newer progress but must not drive the terminal loop.
  const replay=(record:HarnessResult)=>{
    const result=action(record);
    if (result.next?.operation==='resume' && result.next.continueToken) delete result.next;
    return result;
  };
  const evaluation=async(id:string)=>{
    const record=await lookupPlan(id);
    if (record.project!==project) throw invalid();
    const response=await call({action:'evaluation_status',evaluationId:id,runId});
    if (response.kind!=='evaluation') throw invalid();
    return response;
  };
  if (command==='improve' && options.method==='rules') {
    if (!options.finding) throw invalid();
    const result=await call({action:'improvement_start',project,...options.finding});
    if (result.kind!=='improvement'||!('findingId' in result.source)) throw invalid();
    if (result.status!=='stopped') return action(result);
    const [candidate]=result.candidates;
    const recheckId=result.attempts[0]?.recheckId;
    if (!candidate||!recheckId)
      return {status:'completed',summary:[t('cli.task.noRepair',{reason:result.reason??''}),'wombat status '+result.explorationId].join('\n'),data:result};
    const review=await call({action:'change_review',project,...candidate});
    if (review.kind!=='change' || review.project!==project) throw invalid();
    const summary=[t('cli.task.repaired'),'wombat status '+result.explorationId,review.diff,'wombat view '+recheckId+':'+result.source.findingId,
      'wombat change review --change-id '+review.changeId+' --revision '+review.revision].join('\n');
    return {status:'completed',summary,data:{...result,diff:review.diff}};
  }
  if (command==='eval'||command==='improve') {
    const agent=product(options.agent)??currentAgent();
    const reviewerAgent=product(options.reviewerAgent),improverAgent=product(options.improverAgent);
    const reviewerSpeed=tier(options.reviewerSpeed),improverSpeed=tier(options.improverSpeed);
    if (options.improverSource==='current' && (improverAgent||options.improverModel||options.improverEffort||improverSpeed)) throw invalid();
    const methodOptions={
      ...(options.mode && {mode:options.mode}),...(options.direction && {directions:[options.direction]}),
      ...(options.strategy && {strategy:options.strategy}),...(options.domain!==undefined && {domain:options.domain}),
      ...(options.category!==undefined && {category:options.category})};
    if (command==='improve' && options.mode==='suggest') {
      if (!agent || !value?.trim()) throw invalid();
      const isolated=!!(improverAgent||options.improverModel||options.improverEffort||improverSpeed);
      if (isolated&&!options.improverModel) return wait(t('cli.task.roleModel'),command);
      return action(await call({action:'improvement_start',project,proposal:{requestId:randomUUID(),agent,
        target:providers[agent].layout.instructionTarget,paths:options.paths,goal:value,preserve:options.preserve??t('cli.task.preserve'),
        taskId:options.taskId,source:options.correction?{path:options.correction}:undefined,issue:options.issue,findings:options.finding?[options.finding]:undefined,
        options:methodOptions,improverSource:isolated?'isolated':'current',improverAgent,improverModel:options.improverModel,
        improverEffort:options.improverEffort,improverSpeed,timeoutMs:300000,maxSessions:options.sessions??(isolated?1:0)}}));
    }
    if (improverAgent && improverAgent!==agent && !options.improverModel ||
        reviewerAgent && reviewerAgent!==agent && !options.reviewerModel)
      return wait(t('cli.task.roleModel'),command);
    if (command==='improve'&&!value?.trim() || command==='eval'&&suite&&(caseId||value)) throw invalid();
    if (agent && !supportsTaskExecution(agent)) return wait(t('cli.task.staticOnly',{agent}),command);
    let selected;
    if (command==='improve'||!suite) {
      const list=await call({action:'case_list',project,status:'active',caseType:command==='improve'?'task':undefined});
      if (list.kind!=='case') throw invalid();
      const matches=matchingCases(list.cases,caseId,value);
      if (!matches.length) throw new CoreError('NO_MATCHING_CASES','Select a matching Case.');
      if (matches.length!==1) return {...wait(t('cli.task.select'),'case.list'),data:matches};
      selected=matches[0];
    }
    if (!agent||!model) return wait(t('cli.task.model'),command);
    const {speed,effort,reviewerEffort,improverEffort,reviewerModel,repetitions}=options;
    if (speed!==undefined && speed!=='fast') throw invalid();
    if (repetitions!==undefined && repetitions!==1 && repetitions!==3 && repetitions!==5) throw invalid();
    if (command==='improve'&&selected&&value) {
      const improverSource=options.improverSource;
      if (improverSource!==undefined&&improverSource!=='isolated'&&improverSource!=='current') throw invalid();
      return action(await call({action:'improvement_plan',improverSource,improverAgent,improverSpeed,reviewerAgent,reviewerSpeed,project,agent,model,goal:value,
        caseId:selected.caseId,revision:selected.revision,issue:options.issue,findings:options.finding?[options.finding]:undefined,paths:options.paths,reviewerModel,speed,effort,reviewerEffort,improverEffort,
        improverModel:options.improverModel,reuse:options.reuse,reuseBaseline:options.reuseBaseline,options:methodOptions,steps:options.steps,maxSessions:options.sessions}));
    }
    return action(await call({action:'suite_plan',project,agent,model,reviewerAgent,reviewerSpeed,mode:'regression',suiteId:suite,speed,effort,reviewerModel,reviewerEffort,
      trialTimeoutMs:options.trialTimeoutMs,timeoutMs:options.timeoutMs,caseIds:selected?[selected.caseId]:undefined,repetitions,maxSessions:options.sessions}));
  }
  if (!value) throw invalid();
  if (command==='apply'||command==='undo') {
    if (command==='apply'&&!options.revision) throw new CoreError('INVALID_DEFINITION','Pin a revision.',{field:'revision'});
    const changeId=command==='undo'?value.split('.')[0]:value;
    const review=await call({action:'change_review',project,changeId,revision:options.revision});
    if (review.kind!=='change'||review.project!==project) throw invalid();
    if (command==='undo') return action(await call({action:'change_undo',project,receiptId:value}));
    if (options.activationVersion===undefined)
      throw new CoreError('INVALID_DEFINITION','Pin the reviewed activation.',{field:'activation-version'});
    if ((runId||options.assessmentId||options.evaluationId)&&!(runId&&options.assessmentId&&options.evaluationId))
      throw new CoreError('INVALID_DEFINITION','Pin the complete evidence reference.',{field:'evaluation'});
    const verification=options.evaluationId?(await evaluation(options.evaluationId)).run?.candidate:undefined;
    if (options.evaluationId&&!verification) throw invalid();
    return action(await call({action:'change_apply',project,changeId,revision:review.revision,
      activationVersion:options.activationVersion,verification:verification&&{
        ...verification,assessmentId:options.assessmentId??verification.assessmentId}}));
  }
  const control=command==='pause'||command==='cancel'||command==='stop'?command:undefined;
  if (/^[a-f0-9]{64}$/.test(value)) {
    if (runId) throw invalid();
    const record=await call({action:'improvement_status',project,explorationId:value});
    if (record.kind!=='improvement') throw invalid();
    const {source,segmentId}=record;
    if (command==='status'||!segmentId||record.status==='stopped') return action(record);
    if (control==='stop') return action(await call({action:'improvement_stop',project,explorationId:value,segmentId}));
    if (continueToken && continueToken!==record.runState?.continueToken) return replay(record);
    if (command==='resume' && (record.status==='paused'||record.status==='ready'))
      return action(await call({action:'improvement_resume',project,explorationId:value,stepBudgetMs,continueToken,segmentId}));
    if (control && record.status==='running' && 'baseline' in source)
      return action(await call({action:`exploration_${control}`,baseline:source.baseline,planId:source.planId,segmentId}));
    return action(record);
  }
  if (uuid.test(value)) {
    if (runId) throw invalid();
    const state=await call({action:'suite_status',project,suiteRunId:value});
    if (state.kind!=='suite') throw invalid();
    if (control) return (state.status==='running'||control==='stop'&&state.status==='interrupted')&&state.segmentId?
      action(await call({action:`suite_${control}`,project,suiteRunId:value,segmentId:state.segmentId})):action(state);
    if (command==='status'||!['planned','interrupted'].includes(state.status)) return action(state);
    if (continueToken && continueToken!==state.runState?.continueToken) return replay(state);
    const common={project,suiteRunId:value,stepBudgetMs,requestId:'continue-'+(state.segmentId??'start')};
    return action(await call(state.status==='planned'?{action:'suite_run',...common}:{action:'suite_resume',...common,continueToken}));
  }
  let result=await evaluation(value);
  if (control && result.run?.segmentId && (result.run.status==='running'||control==='stop'&&result.run.recoverable))
    return action(await call({action:`evaluation_${control}`,evaluationId:value,runId:result.run.runId,segmentId:result.run.segmentId}));
  const linked=result.run?undefined:result.improvement?.reuseBaseline;
  const planId=linked?result.plan.evaluationId:undefined;
  if (command==='resume' && !linked && (!result.run||result.run.recoverable)) {
    if (continueToken && continueToken!==result.run?.runState?.continueToken) return replay(result);
    const started=await call(result.run?{action:'evaluation_resume',stepBudgetMs,continueToken,evaluationId:value,runId:result.run.runId,
      requestId:'resume-'+result.run.segmentId}:
      {action:'evaluation_run',stepBudgetMs,evaluationId:value,requestId:'start'});
    if (started.kind!=='evaluation') return action(started);
    result=started;
  }
  const baseline=linked??result.run?.baseline;
  if (!result.improvement||!linked&&result.run?.status!=='completed'||!baseline||result.plan.status!=='ready') return action(result);
  const exploration=await call({action:'exploration_status',baseline,planId});
  if (exploration.kind!=='exploration') throw invalid();
  if (control) return (exploration.status==='running'||control==='stop'&&exploration.status!=='stopped')&&exploration.segmentId?
    action(await call({action:`exploration_${control}`,baseline,planId,segmentId:exploration.segmentId})):action(exploration);
  if (continueToken && continueToken!==exploration.runState?.continueToken) return replay(exploration);
  if (command==='resume'&&exploration.status==='paused'&&exploration.segmentId)
    return action(await call({action:'improvement_resume',project,explorationId:exploration.explorationId,stepBudgetMs,continueToken,segmentId:exploration.segmentId}));
  if (command==='status'||exploration.status!=='ready') return action(exploration);
  return action(await call({action:'improvement_start',stepBudgetMs,baseline,planId,requestId:exploration.explorationId}));
}
