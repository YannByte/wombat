import {CoreError,type Command,type ImprovementResult,type RoleAttempt} from '../contracts.js';
import {isImprovementResult} from '../generated/validate-records.js';
import {digest,fingerprint,materialIndex,object,stampRun,type Authorize,type ReadAgent,type ReviewFiles} from '@wombat/runtime';
import {editable,resolveScope,treeAccess,verifyEdit} from './edit-scope.js';
import {treeEdit,outsideProject,type WorkspaceService,type StaticWorkspaceAgent} from '@wombat/workspace';
import {planMethod,runImprover} from '../engine.js';
import type {Improver,ImprovementRequest} from '../improver.js';
import type {Proposal,ResumeCommand} from '../operations.js';
import type {ImprovementStorage} from '../storage.js';
import {indexedObservations,materialCatalog} from './materials.js';
import {explorationId} from './identity.js';
import {AwaitingAdvice,methodAdvice,type AdvicePorts} from './advice.js';
import {bindImprover,improverProfile,proposalFindings,type ImprovementPorts} from './plan-exploration.js';

type State={evidenceSha256:string;proposal:Proposal;scope:string;report:ImprovementResult;calls:RoleAttempt[]};
export type ProposalHandler=(request:Request,workspace:WorkspaceService,layout:StaticWorkspaceAgent,method:Improver,
  assembly:string,authorize:Authorize,signal:AbortSignal,advice:AdvicePorts,readAgent?:ReadAgent,
  finding?:ImprovementPorts['findingForProposal'],issueEvidence?:ImprovementPorts['issueEvidence'])=>Promise<ImprovementResult>;
type Request=Extract<Command|ResumeCommand,{proposal:object}>;
const conflict=()=>new CoreError('CHANGE_CONFLICT','The authorized proposal inputs or binding changed.');
function save(storage:ImprovementStorage,state:State,version:number) {
  const {report}=state;
  if (!isImprovementResult(report)) throw conflict();
  return storage(storage.files.open(report.project),db=>db.save('exploration',report.explorationId,
    {...state,seal:fingerprint(state)},version));
}
export function readProposal(storage:ImprovementStorage,project:string,id:string,stop?:string) {
  const row=storage(storage.files.open(project),db=>db.read('exploration',id));
  const value=row?.value;
  if (!row||!object(value)||!isImprovementResult(value.report)) throw conflict();
  const {seal,...data}=value;
  const state=data as State;
  const {report,proposal}=state;
  if (fingerprint(data)!==seal || report.project!==project || !('proposalId' in report.source) ||
      fingerprint(proposal)!==report.source.proposalId || explorationId(project,report.source)!==id ||
      report.explorationId!==id || report.selection || report.attempts.length>1) throw conflict();
  if (stop && report.segmentId===stop && report.status!=='stopped') {
    report.status='stopped';
    report.reason='STOPPED';
    delete report.handoff;
    if (report.runState) Object.assign(report.runState,{status:'completed',reason:'stopped'});
    save(storage,state,row.version);
  }
  return {...state,version:row.version};
}

export function proposalBudget(source:'current'|'isolated',sessions?:number) {
  const maxSessions=sessions??(source==='isolated'?1:0);
  if(!Number.isSafeInteger(maxSessions)||maxSessions<0||maxSessions>100)
    throw new CoreError('INVALID_ARGUMENT','Invalid proposal session budget.');
  return {maxSessions,timeoutMs:300000};
}

// No synthetic evaluation, trial, or execution authority for a proposal.
export async function proposalExploration(storage:ImprovementStorage,request:Request,workspace:WorkspaceService,
    layout:StaticWorkspaceAgent,method:Improver,assemblySha256:string,authorize:Authorize,outer:AbortSignal,
    advice:AdvicePorts,readAgent?:ReadAgent,findingForProposal?:ImprovementPorts['findingForProposal'],issueEvidence?:ImprovementPorts['issueEvidence']) {
  const project=storage.files.projectRoot(request.project);
  outsideProject(storage.files,project);
  const {proposal}=request;
  const {agent,goal,preserve,taskId}=proposal;
  const current=proposal.improverSource==='current';
  const hosted=current&&proposal.timeoutMs===undefined&&proposal.maxSessions===undefined;
  if(!hosted&&(proposal.timeoutMs===undefined||proposal.maxSessions===undefined))
    throw new CoreError('INVALID_ARGUMENT','An independent proposal requires execution limits.');
  const {timeoutMs=0,maxSessions=0}=proposal;
  const proposalId=fingerprint(proposal),source={proposalId};
  const id=explorationId(project,source);
  const old=storage(storage.files.open(project),db=>db.read('exploration',id)) && readProposal(storage,project,id);
  if (request.action==='improvement_resume' && (!old || request.explorationId!==id || request.segmentId!==old.report.segmentId)) throw conflict();
  if (old && (request.action==='improvement_start'||old.report.status==='stopped')) {
    if(request.action==='improvement_resume'&&(request.handoffId||request.result)){
      const prior=old.calls.find(call=>call.source==='current'&&call.attemptId===request.handoffId);
      if(!prior||!request.result||prior.outputSha256!==fingerprint(request.result))throw conflict();
    }
    return old.report;
  }
  if(!hosted)proposalBudget(proposal.improverSource,maxSessions);
  const correction=workspace.assets.sourceIdentity(proposal,project);
  const findings=proposalFindings({findingForProposal,issueEvidence},project,agent,proposal);
  const task=taskId?await workspace.taskAction({action:'task_read',project,taskId},authorize,outer):undefined;
  if (task && task.kind!=='task') throw conflict();
  const resolve=(frozen=old?.report.preview?.editScope)=>resolveScope(workspace.assets,method,{project,...proposal},
    [...findings.map(f=>f.subject),...task?.materials.filter(m=>m.available).map(m=>m.path)??[]],frozen,true);
  const {target,tree,asset,editScope,companions}=resolve();
  const allowed=editable(editScope);
  const entry=workspace.assets.layout.editEntry(target);
  if (!entry || !layout.matchesLayout(agent,entry) || !goal.trim() || !preserve.trim() ||
      current && (proposal.improverModel||proposal.improverAgent||proposal.improverSpeed||proposal.improverEffort) ||
      !current && !proposal.improverModel?.trim()) throw new CoreError('INVALID_ARGUMENT','Check the proposal target and model.');

  const feedback:import('../improver.js').FeedbackRef[]=(proposal.findings??[]).map(ref=>({kind:'finding',ref}));
  const input:ImprovementRequest={workspace:project,target,goal:{description:goal,preserve},scope:{editable:allowed},
    verification:'proposal',lessons:[],budget:hosted?{}:{timeoutMs,maxSessions},costs:{pair:0,currentRoles:[],currentByDefault:current},
    feedback};
  if (correction) feedback.push({kind:'correction',ref:correction});
  if (taskId) feedback.push({kind:'execution',ref:{taskId}});
  const policy=planMethod(method,input,proposal.options);
  if (policy.preview) policy.preview.editScope=editScope;
  if (old && (old.report.methodRevision!==method.revision || old.report.assemblySha256!==assemblySha256 ||
      fingerprint([old.report.preview])!==fingerprint([policy.preview]))) throw conflict();
  if (maxSessions<policy.estimate.sessions) throw new CoreError('SESSION_LIMIT','Insufficient proposal budget.');
  const profile={agent,model:proposal.improverModel??'',exploration:proposal};
  const role=current?undefined:await bindImprover(storage,readAgent,profile,outer);
  const evidenceSha256=fingerprint({asset,editScope:editScope.sha256,correction,findings,binding:role?.fingerprint,task:task&&fingerprint(task),
    agent,goal,preserve,source:proposal.improverSource,direction:policy.preview?.direction,
    profile:current?undefined:improverProfile(profile),version:layout.surface(agent),method:method.id,revision:method.revision});
  const conditions={input,policy,asset,correction,findings,proposalId,task:task&&fingerprint(task),binding:role?.fingerprint,revision:method.revision};
  const scope=authorize({operation:'improvement.start',project,effects:current?['read','asset']:['read','asset','model'],
    bindings:hosted?{}:{sessions:maxSessions,models:[proposal.improverModel]},details:conditions},old?.scope);
  const report:ImprovementResult=old?.report??{kind:'improvement',project,source,method:method.id,methodRevision:method.revision,
    assemblySha256,explorationId:id,segmentId:digest(id+'/1'),preview:policy.preview,status:'ready',
    lessons:[],gaps:[],candidates:[],attempts:[],verification:{kind:'behavioral',status:'unverified',reason:'NO_TRIAL'}};
  const calls=old?.calls??[];
  const usage={runState:report.runState,sessions:report.runState?.usage.sessions??0,elapsedMs:report.runState?.usage.elapsedMs??0};
  let version=old?.version??0;
  const checkpoint=()=>{
    if(!hosted)stampRun(usage,report.status==='stopped'?{status:'completed',reason:report.decision==='review'?'goal_reached':'no_progress'}:
      {status:'paused',reason:report.status},id,conditions,{timeoutMs,maxSessions},[]);
    if(!hosted)report.runState=usage.runState;
    version=save(storage,{report,scope,proposal,calls,evidenceSha256},version);
  };
  if (request.action==='improvement_start') {checkpoint();return report;}
  if (!current && usage.sessions>=maxSessions) {
    report.status='stopped';
    report.reason='SESSION_LIMIT';
    report.gaps.push('SESSION_LIMIT');
    checkpoint();
    return report;
  }

  const pending=report.handoff;
  if (request.handoffId!==pending?.handoffId || !!request.result!==!!pending) throw conflict();
  if(hosted&&request.result&&!(object(request.result)&&object(request.result.hostReply)))throw conflict();
  const submit=pending && request.result && {...pending,result:request.result};
  const invoke=methodAdvice(advice,method)(project,{proposalId,budget:proposal},submit);
  const started=performance.now();
  const remaining=timeoutMs-usage.elapsedMs;
  if (!hosted && remaining<=0) throw new CoreError('EVALUATION_TIMEOUT','Proposal budget exhausted.');
  const signal=hosted?outer:AbortSignal.any([outer,AbortSignal.timeout(remaining)]);
  const attemptId=digest(id+'/attempt');
  const initial=tree?.flatMap(f=>f.before===null?[]:[{path:f.path,content:f.before}])??[];
  const files:ReviewFiles={};
  const catalog=materialCatalog(files);
  Object.assign(files,materialIndex('current',{content:tree?catalog.payload(asset.baseline):asset.baseline,
    ...tree?{files:tree.slice(1).map(f=>({path:f.path,content:catalog.payload(f.before)}))}:{}}));
  const documents=[];

  if (task) for (const [index,item] of task.materials.entries()) {
    if (!item.available) {documents.push(item);continue;}
    const loaded=await workspace.taskAction({action:'task_read',project,taskId:task.taskId,artifactId:item.artifactId},authorize,signal);
    if (loaded.kind!=='task'||!loaded.selected) throw conflict();
    documents.push({...item,...catalog.payloadBytes(loaded.selected.base64,index)});
  }
  Object.assign(files,materialIndex('task',{prompt:task?.prompt??goal,materials:documents,gaps:task?.gaps}));
  const observations=correction?[{id:'correction',observation:workspace.assets.correctionText(project,correction)}]:[];
  const available=!!(editScope.source==='explicit'||initial.length||asset.baseline?.trim()||observations.length||findings.length||task||
    editScope.files.some(f=>f.action==='create' && f.reason==='component'));
  const deny=():never=>{throw conflict();};
  try {
    const outcome=await runImprover(method,{...policy,method:method.id,methodRevision:method.revision},{
      signal,exploration:{...input,id,options:policy.options??{}},budget:{remaining:()=>({sessions:maxSessions-usage.sessions,timeMs:remaining})},
      evidence:{list:()=>input.feedback,history:()=>structuredClone(report.attempts)},
      revisions:{register:deny},attempts:{progress:deny},checkpoint:{load:()=>({closed:false,completedSteps:0}),save:deny},
      agents:{sessionCost:()=>Number(!current),async invoke(batch) {
        if (!batch.session || !policy.roles.includes(batch.session) || report.attempts.length) throw conflict();
        const [item,extra]=batch.prepare({tree:tree && {...treeAccess(tree,initial,allowed,editScope.dependencies),unchanged:files=>fingerprint(files)===fingerprint(initial)},
          standing:!workspace.assets.layout.isSkill(target),current:asset.baseline,original:asset.baseline,findings,available:[],criteria:[],failures:[],
          uncertain:true,correction:()=>observations,task:{id:'task',observation:'evidence/task-index.json'},content:deny,citations:()=>undefined,
          materials:{unverified:true,goal,preserve,target,targetAgent:agent,current:'evidence/current-index.json',task:'evidence/task-index.json',
            surface:{version:layout.surface(agent),instruction:workspace.assets.layout.isSkill(target)?layout.instructionTarget(agent):target,
              skillRoots:layout.directories(agent),editable:allowed,dependencies:editScope.dependencies,...tree?{files:editScope.files}:{}}}});
        if (!item||extra||!('data' in item)) throw conflict();
        if (!available) return;
        const visible=indexedObservations(item.data,files);
        const context={materials:visible.files,ownerAttemptId:attemptId,retryHint:item.retryHint};
        const decision=await invoke(role?{...context,...role,...improverProfile(profile),signal,timeoutMs:remaining,
          reserveSession(){if (usage.sessions>=maxSessions) throw new CoreError('SESSION_LIMIT','Proposal budget exhausted.');
            usage.sessions++;checkpoint();}}:context,calls,batch.session,{...visible.data,slot:1},1,item.decode);
        if (!decision || decision.kind==='skip') {report.gaps.push(decision?.reason??'INVALID_PROPOSAL');return;}
        if (decision.kind!=='edit'||signal.aborted ||
            ![...findings,...observations,{id:'task'}].some(item=>item.id===decision.edit.evidence) ||
            correction && workspace.assets.correctionText(project,correction)!==observations[0].observation ||
            storage(storage.files.open(project),db=>db.read('exploration',id)?.version)!==version) throw conflict();
        resolve(editScope);
        const {content,evidence}=decision.edit;
        if (tree) verifyEdit(editScope,tree,content,decision.edit.files);
        const changes=tree && treeEdit(project,tree,content,decision.edit.files,asset.dependencies);
        if (changes?.unverifiedPaths) report.gaps.push('COMPONENT_UNAVAILABLE');
        const {changeId,revision}=changes?workspace.proposeSuggestion(project,target,asset.baseline,content,goal,attemptId,companions!,changes):
          workspace.proposeWorkspaceEdit({action:'propose',project,path:target,goal,content,operationId:attemptId,
          expectedSha256:asset.baseline===null?null:digest(asset.baseline)});
        report.attempts.push({attemptId,role:batch.role,reason:decision.reason,revision:{changeId,revision},
          metadata:{...item.metadata,...decision.metadata,evidence}});
      }},
    });
    const accepted=calls.find(c=>c.host&&c.status==='accepted');
    if(accepted)report.hostReview=accepted;
    report.reason=outcome.reason;
    report.decision=outcome.decision.kind;
    report.gaps.push(...outcome.gaps);
    if (!available) report.gaps.push('INSUFFICIENT_EVIDENCE');
    report.candidates=report.attempts.flatMap(a=>a.revision && outcome.candidates.includes(a.attemptId)?[a.revision]:[]);
    report.status='stopped';
    delete report.handoff;
  } catch (error) {
    if (error instanceof CoreError && ['SESSION_LIMIT','EVALUATION_TIMEOUT','CANCELLED'].includes(error.code)) {
      report.status='stopped';
      report.reason=error.code;
      report.gaps.push(error.code);
    } else if (!(error instanceof AwaitingAdvice) || error.invalid) {
      if (error instanceof AwaitingAdvice) throw new CoreError('INVALID_ARGUMENT','Invalid proposal.');
      throw error;
    } else {
      report.handoff=error.handoff;
      report.status='awaiting_proposal';
    }
  }
  if(!hosted)usage.elapsedMs+=Math.ceil(performance.now()-started);
  checkpoint();
  return report;
}
