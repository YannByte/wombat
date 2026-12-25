import {workspaceCommand as dispatchTask} from '../commands/entry.js';
import {identify} from '../commands/references.js';
import {commandText,projectCommand} from '../commands/command.js';
import {detailCommand,flag} from '../commands/routes.js';
import {CoreError,type AgentId,type HarnessResult} from '../contracts.js';
import type {Result} from '../ports.js';
import {label,t} from '../copy/index.js';
import {terminal} from '../session.js';
import type {Command,Options,TaskReply,Preview} from '../ports.js';

const invalid=()=>new CoreError('INVALID_ARGUMENT','Invalid command or workspace scope.');
const wait=(summary:string,operation:string):Result<never>=>({status:'waiting',summary,next:{operation,arguments:operation==='case.list'?undefined:['--help']}});
const status=(id:string,state:string)=>state==='STEP_BUDGET_TOO_SMALL'?t('cli.task.shortStep',{id}):
  state==='STEP_BUDGET'?t('cli.task.yielded',{id}):t('cli.task.state',{id,state:label(state)});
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
  const mode=t('cli.task.mode',{mode:label(preview.mode),stop:label(preview.stop),direction:preview.direction?label(preview.direction):t('cli.both'),
    deliverable:label(preview.deliverable),sessions:String(preview.sessions)});
  if (!scope) return mode;
  const reasons:Record<string,string>={
    entry:t('cli.scope.entry'),dependency:t('cli.scope.dependency'),explicit:t('cli.scope.explicit'),
    finding:t('cli.scope.finding'),goal:t('cli.scope.goal'),component:t('cli.scope.component'),
  };
  return [mode,t('cli.task.scope',{source:scope.source}),
    ...scope.files.map(f=>'  '+label(f.action)+' · '+f.path+' · '+f.components.join(', ')+' · '+(reasons[f.reason]??f.reason)+' · '+label(f.trial)),
    ...scope.dependencies.length?[t('cli.task.dependencies',{paths:scope.dependencies.join(', ')})]:[],
    ...scope.gaps.map(gap=>gap.startsWith('CONTEXT_DEPENDENCY limit ')?t('cli.dependency.contextLimit'):
      gap.startsWith('CONTEXT_DEPENDENCY ')?t('cli.dependency.context',{gap}):gap)].join('\n');
}
function preview(value: Extract<HarnessResult,{kind:'evaluation'|'suite'}>) {
  if (value.kind==='suite') {
    const rows=[...new Map(value.rows.map(row=>[row.caseId,row])).values()];
    const summary=t('cli.task.suite',{cases:rows.map(row=>row.title+' × '+row.repetitions).join(', '),
      agent:value.agent,models:value.models.map(model=>display({model,effort:value.effort,speed:value.speed})).join(', '),sessions:String(value.maxSessions),trialSeconds:String((value.trialTimeoutMs??30000)/1000),seconds:String(value.timeoutMs/1000)});
    const profile=terminal().operations.facts.reviewer({...value,model:value.models[0]});
    return value.needs?.content||value.needs?.blind?summary+'\n'+t('cli.task.reviewer',{model:display(profile)}):summary;
  }
  const {plan}=value;
  const limits=value.improvement?.budget;
  if (!limits) return [plan.target,display(plan),plan.changeId,plan.revision,
    plan.reviews?.content? t('cli.task.reviewer',{model:display(terminal().operations.facts.reviewer(plan))}):undefined,
    ...plan.criteria.filter(rule=>rule.kind==='content').map(rule=>rule.path)].filter(Boolean).join(' · ');
  const domain=[limits.options?.domain,limits.options?.category].filter(Boolean).join(' / ');
  const overview=t('cli.task.plan',{domain:domain||t('cli.unspecified'),goal:limits.goal,preserve:limits.preserve,target:(value.improvement?.preview?.editScope?.files.filter(f=>f.action!=='read').map(f=>f.path)??[plan.target,...plan.companions??[]]).join(", "),agent:plan.agent,
    model:display({model:plan.model,effort:plan.effort,speed:plan.speed}),proposer:limits.improverSource==='current'?t('cli.task.current'):display(terminal().operations.facts.improverProfile({...plan,exploration:limits})),reviewer:plan.reviews?.content||plan.reviews?.blind?display(terminal().operations.facts.reviewer(plan)):t('cli.task.deterministic'),
    strategy:limits.options?.strategy?label(String(limits.options.strategy)):t('cli.unspecified'),steps:String(limits.steps??0),sessions:String(limits.maxSessions),seconds:String(limits.timeoutMs/1000)});
  if (value.improvement?.improverGap) return overview+'\n'+t('cli.task.improverGap',{command:commandText(['models','--agent',limits.improverAgent??plan.agent])});
  return [modeSummary(value.improvement?.preview),overview].filter(Boolean).join('\n');
}
export const action=(value:HarnessResult):Result<HarnessResult>=>{
  const result=present(value);
  if (value.kind==='suite'||value.kind==='evaluation') {
    const budget=value.kind==='evaluation'&&value.improvement?terminal().operations.facts.improvementBudget(value,value.improvement):terminal().operations.facts.evaluationBudget(value);
    result.summary+='\n'+t('cli.catalog.budget',{minimum:String(budget.minimum??'N/A'),estimated:String(budget.estimated),allowed:String(budget.allowed)});
    if (budget.warning) result.summary+='\n'+t('cli.catalog.short');
    const stats=terminal().operations.facts.outcomes(value);
    result.summary+='\n'+t('cli.catalog.coverage',{unit:stats.unit==='criterion'?t('cli.catalog.criterion'):stats.unit==='probe'?t('cli.catalog.probe'):t('cli.catalog.mixed'),executed:String(stats.executed),planned:String(stats.planned),
      execution:label(stats.execution),verdict:label(stats.verdict),conclusive:String(stats.conclusive),unknown:String(stats.unconfirmed),
      rate:stats.passRate===null?t('cli.catalog.rateUnknown'):Math.round(100*stats.passRate)+'%'});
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
    const coverage=value.kind==='suite'||value.kind==='evaluation'?terminal().operations.facts.outcomes(value):undefined;
    return {...result,summary:result.summary.split('\n')[0]+warning,data:{...issueStatus,id,state,reason,runId:evaluation?.run?.runId,handoff:'handoff' in value?value.handoff:undefined,outcomes:coverage}};
  }
  if (value.kind==='evaluation') {
    const {plan,run,improvement}=value;
    const {criteria,inputs,userFiles,staticCheck,...settings}=plan;
    const data={kind:value.kind,plan:{...settings,inputs:inputs.map(i=>i.path),userFiles:userFiles?.map(i=>i.path),
      criteria:criteria.map(({id,purpose,kind,mandatory})=>({id,purpose,kind,mandatory}))},
      improvement,run:run&&{runId:run.runId,status:run.status,reason:run.reason,recoverable:run.recoverable,usage:run.usage,sessions:run.sessions,elapsedMs:run.elapsedMs,
        runState:run.runState,baseline:run.baseline,candidate:run.candidate,reusedTrialIds:run.reusedTrialIds,
        comparisons:run.comparisons.map(({criterionId,outcome})=>({criterionId,outcome}))},outcomes:terminal().operations.facts.outcomes(value)};
    return {...result,data};
  }
  if (value.kind==='suite') {
    const {rows,...settings}=value;
    return {...result,data:{...settings,outcomes:terminal().operations.facts.outcomes(value),rows:rows.slice(0,20).map(
      ({caseId,title,target,revision,status,reason,environmentError,repetition,repetitions})=>
        ({caseId,title,target,revision,status,reason,environmentError,repetition,repetitions})),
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
  const execution=terminal().operations.facts.executionStatus(value);
  if (execution==='blocked'||execution==='partial'||execution==='failed') return execution;
  const state=value.kind==='suite'?value.runState:value.run?.runState;
  return state?.status==='failed'?'failed':'completed';
}

export const present=(value:HarnessResult):Result<HarnessResult>=>{
  switch (value.kind) {
    case 'change': return {status:'completed',summary:value.status==='applied'&&value.receiptId?
      [status(value.changeId,value.status),t('cli.receipt',{id:value.receiptId})].join('\n'):status(value.receiptId??value.changeId,value.status),data:value};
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
        [status(value.explorationId,[value.reason??value.status,value.verification?.status,value.verification?.reason].flatMap(s=>s?[label(s)]:[]).join(' · ')),modeSummary(value.preview),
          ...value.decision==='review'&&value.preview?value.attempts.flatMap(a=>[a.reason,a.metadata?.counterexample]):[],
          ...value.gaps,
          ...value.observations?.map(row=>row.criterionId+' · '+label(row.before)+' → '+label(row.after)+' · '+label(row.outcome))??[],
          ...value.candidates.map(c=>projectCommand(value.project,'change','review','--change-id',c.changeId,'--revision',c.revision)),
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


export async function workspaceCommand(command:Command,options:Options,query:{signal:AbortSignal;progress?:(phase:string)=>void},json=false):Promise<Result<unknown>> {
  const reply=await dispatchTask(command,options,query);
  if(reply.kind==='preview')return previewResult(reply);
  if(reply.kind==='waiting'){
    const {reason,agent,data}=reply;
    const message=reason==='agent'?t('cli.task.agent'):reason==='staticOnly'?t('cli.task.staticOnly',{command:projectCommand(options.project,'diagnose','--agent',agent!)}):
      reason==='select'?t('cli.task.select'):reason==='roleModel'?t('cli.task.roleModel'):t('cli.task.model');
    return {...wait(message,reason==='select'?'case.list':command),data};
  }
  if(reply.kind==='repair') return identify(repair(reply,json),options.project,json,reply.review);
  const data=reply.value;
  if(data.kind==='agents'){
    const summary=data.agents.map(item=>[
      item.agent,label(item.availability),item.version,item.login&&label(item.login),
      Object.entries(item.capabilities).filter(([,enabled])=>enabled).map(([name])=>label(name)).join(', '),item.gap,
    ].filter(Boolean).join(' · ')).join('\n')||t('cli.task.emptyAgents');
    return {status:'completed',summary,data};

  }
  if(data.kind==='models'){
    const summary=data.gap??(data.models.map(item=>[item.model,item.efforts.join(', '),
      t('cli.task.fast',{support:label(item.fast)})].filter(Boolean).join(' · ')).join('\n')||t('cli.task.emptyModels'));
    return {status:data.gap?'waiting':'completed',summary,data};

  }
  const result=action(data);
  if(reply.replay && result.next?.operation==='resume' && result.next.continueToken) delete result.next;
  return result;
}

function repair({record:result,review,findingId}:Extract<TaskReply,{kind:'repair'}>,json:boolean):Result<unknown>{
  const follow=(...args:string[])=>projectCommand(result.project,...args);
  const statusHint=follow('status',result.explorationId);
  if(!review) return {status:'completed',summary:[t('cli.task.noRepair',{reason:result.reason??''}),statusHint].join('\n'),data:result};
  const summary=[t('cli.task.repaired'),...json?[statusHint]:[],review.diff,...json?[follow('view',result.attempts[0].recheckId+':'+findingId)]:[],
    ...json||!terminal().operations.references?[follow('change','review','--change-id',review.changeId,'--revision',review.revision)]:[]].join('\n');
  return {status:'completed',summary,data:{...result,diff:review.diff}};
}

export function previewResult(reply:Preview):Result<unknown>{
  const display=(key:string,value:unknown)=>{
    if(key==='skipped'&&Array.isArray(value))return value.map(reason=>label(String(reason))).join(', ');
    if(key==='mode'&&reply.data.budget){
      if(value==='full')return t('cli.diagnosis.full');
      if(value==='selective')return t('cli.diagnosis.selective');
    }
    if(key==='mode')return label(String(value));
    if(key==='improverAgent'&&value==='current')return t('cli.task.current');
    return Array.isArray(value)?value.join(', '):String(value);
  };
  const lines=Object.entries(reply.data).flatMap(([key,v])=>{
    if(v===undefined||key==='rows'&&reply.data.tasks)return [];
    if(key==='budget'&&v&&typeof v==='object')return Object.entries(v)
      .filter(([name,value])=>value!==undefined&&(name!=='sessions'||reply.data.maxSessions===undefined))
      .map(([name,value])=>label(name,'field')+'  '+display(name,value));
    return [label(key,'field')+'  '+display(key,v)];
  });
  return {status:'completed',summary:[t('cli.preview'),...lines].join('\n'),data:{dryRun:true,...reply.data}};
}
