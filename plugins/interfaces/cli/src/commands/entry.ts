import {isRepetitionCount} from './human-input.js';
import {terminal} from '../session.js';
import {preview,previewCases} from './preview.js';
import {CoreError,type AgentId,type HarnessResult,type OperationInput} from '../contracts.js';
import type {Command,Options,TaskReply,Query} from '../ports.js';
import {randomUUID} from 'node:crypto';


const invalid=()=>new CoreError('INVALID_ARGUMENT','Invalid command or workspace scope.');

const action=(value:HarnessResult):TaskReply=>({kind:'result',value});
const replay=(value:HarnessResult):TaskReply=>({kind:'result',value,replay:true});
function product(id?:string):AgentId|undefined {
  if (id===undefined||terminal().operations.isAgent(id)) return id;
  throw invalid();
}
function tier(value?:string) {
  if (value===undefined||value==='fast') return value;
  throw invalid();
}

export async function workspaceCommand(command:Command,options:Options,query:Query):Promise<TaskReply> {
  return terminal().operations.withRequests(query,({call,lookupPlan})=>executeCommand(command,options,call,lookupPlan));
}

async function executeCommand(command:Command,options:Options,call:(request:OperationInput)=>Promise<HarnessResult>,
  lookupPlan:(id:string)=>Promise<{project:string}>):Promise<TaskReply> {
  if (command==='agents') {
    const data=await call({action:'agent_list'});
    if (data.kind!=='agents') throw invalid();
    return action(data);
  }
  if (command==='models') {
    const agent=product(options.agent);
    if (!agent) throw invalid();
    const data=await call({action:'model_list',agent});
    if (data.kind!=='models') throw invalid();
    return action(data);
  }
  const {currentAgent,instructionTarget,supportsTaskExecution,projectRoot,facts:{matchingCases,uuid}}=terminal().operations;
  const project=projectRoot(options.project);
  const {value,model,caseId,suite,runId,stepBudgetMs,continueToken}=options;
  if (continueToken!==undefined && (command!=='resume'||!/^[a-f0-9]{64}$/.test(continueToken))) throw invalid();
  const evaluation=async(id:string)=>{
    const record=await lookupPlan(id);
    if (record.project!==project) throw invalid();
    const response=await call({action:'evaluation_status',evaluationId:id,runId});
    if (response.kind!=='evaluation') throw invalid();
    return response;
  };
  if (command==='improve' && options.method==='rules') {
    if (!options.finding) throw invalid();
    if(options.dryRun){
      const check=await call({action:'check_findings',project,...options.finding});
      if(check.kind!=='check'||!check.findings.length)throw invalid();
      const finding=check.findings.find(f=>f.id===options.finding?.findingId);
      if(!finding?.repairable)throw invalid();
      return preview({mode:'rules',target:finding.subject,rules:[finding.rule],...options.finding,maxSessions:0});
    }
    const result=await call({action:'improvement_start',project,...options.finding});
    if (result.kind!=='improvement'||!('findingId' in result.source)) throw invalid();
    if (result.status!=='stopped') return action(result);
    const repair={kind:'repair' as const,record:result,findingId:result.source.findingId};
    const [candidate]=result.candidates;
    const recheckId=result.attempts[0]?.recheckId;
    if (!candidate||!recheckId) return repair;
    const review=await call({action:'change_review',project,...candidate});
    if (review.kind!=='change' || review.project!==project) throw invalid();
    return {...repair,review};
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
      if (!value?.trim()) throw invalid();
      if(!agent)return {kind:'waiting',reason:'agent'};
      const isolated=!!(improverAgent||options.improverModel||options.improverEffort||improverSpeed);
      if (isolated&&!options.improverModel) return {kind:'waiting',reason:'roleModel'};
      const improverSource=isolated?'isolated':'current';
      const budget=terminal().operations.facts.proposalBudget(improverSource,options.sessions);
      if(options.dryRun)return preview({mode:'suggest',agent,paths:options.paths,
        target:options.paths?undefined:instructionTarget(agent),improverAgent:isolated?improverAgent??agent:'current',
        model:options.improverModel,...budget});
      return action(await call({action:'improvement_start',project,proposal:{requestId:randomUUID(),agent,
        target:instructionTarget(agent),paths:options.paths,goal:value,preserve:options.preserve??'Preserve existing constraints and unrelated behavior',
        taskId:options.taskId,source:options.correction?{path:options.correction}:undefined,issue:options.issue,findings:options.finding?[options.finding]:undefined,
        options:methodOptions,improverSource,improverAgent,improverModel:options.improverModel,
        improverEffort:options.improverEffort,improverSpeed,...budget}}));
    }
    if (improverAgent && improverAgent!==agent && !options.improverModel ||
        reviewerAgent && reviewerAgent!==agent && !options.reviewerModel)
      return {kind:'waiting',reason:'roleModel'};
    if (command==='improve'&&!value?.trim() || command==='eval'&&suite&&(caseId||value)) throw invalid();
    if (agent && !supportsTaskExecution(agent)) return {kind:'waiting',reason:'staticOnly',agent};
    let selected;
    if (command==='improve'||!suite) {
      const list=await call({action:'case_list',project,status:'active',caseType:command==='improve'?'task':undefined});
      if (list.kind!=='case') throw invalid();
      const matches=matchingCases(list.cases,caseId,value);
      if (!matches.length) throw new CoreError('NO_MATCHING_CASES','Select a matching Case.');
      if (matches.length!==1) return {kind:'waiting',reason:'select',data:matches};
      selected=matches[0];
    }
    if (!agent||!model) return {kind:'waiting',reason:'model'};
    const {speed,effort,reviewerEffort,improverEffort,reviewerModel,repetitions}=options;
    if (speed!==undefined && speed!=='fast') throw invalid();
    if (repetitions!==undefined && !isRepetitionCount(repetitions)) throw invalid();
    if(options.dryRun)return previewCases(project,call,{agent,model,reviewerModel,maxSessions:options.sessions,
      trialTimeoutMs:options.trialTimeoutMs,timeoutMs:options.timeoutMs},{suiteId:suite,caseId:selected?.caseId,repetitions,
        mode:options.mode,steps:options.steps,paths:options.paths,improverModel:options.improverModel,
        improverAgent:options.improverSource??improverAgent,reviewerAgent});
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
    if(command==='undo'&&options.dryRun){
      const review=await call({action:'change_review',project,changeId,revision:options.revision});
      if(review.kind!=='change'||review.project!==project)throw invalid();
      if(review.receiptId!==value||review.status!=='applied')throw invalid();
      return preview({receiptId:value,paths:review.files.map(f=>f.path+' · '+f.afterHash+' → '+(f.beforeHash??'/dev/null'))});
    }
    if (command==='undo') return action(await call({action:'change_undo',project,receiptId:value}));
    if (options.activationVersion===undefined)
      throw new CoreError('INVALID_DEFINITION','Pin the reviewed activation.',{field:'activation-version'});
    if ((runId||options.assessmentId||options.evaluationId)&&!(runId&&options.assessmentId&&options.evaluationId))
      throw new CoreError('INVALID_DEFINITION','Pin the complete evidence reference.',{field:'evaluation'});
    const verification=options.evaluationId?(await evaluation(options.evaluationId)).run?.candidate:undefined;
    if (options.evaluationId&&!verification) throw invalid();
    const result=await call({action:'change_apply',project,changeId,revision:options.revision!,
      ...(options.dryRun?{preview:true}:{}),reviewedTreeSha256:options.reviewedTreeSha256,
      activationVersion:options.activationVersion,verification:verification&&{
        ...verification,assessmentId:options.assessmentId??verification.assessmentId}});
    if(result.kind!=='change')throw invalid();
    return options.dryRun?preview({changeId,revision:result.revision,activationVersion:result.activationVersion,
        unverifiedPaths:result.unverifiedPaths,diff:result.diff}):action(result);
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
