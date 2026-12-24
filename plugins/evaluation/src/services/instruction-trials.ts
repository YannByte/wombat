import path from 'node:path';
import {bind} from './task-plan.js';
import {archiveTrace,captureArtifact,reviewText} from './task-files.js';
import {interactionSha256} from '../trial/runner.js';
import type {TrialRunner} from '../trial/types.js';
import {defaultTrialTimeoutMs} from '../session-budget.js';
import {sumUsage,missing,type Usage} from './trial-usage.js';
import {digest,fingerprint,object,scopedId,type SessionTurn,type EnvironmentBinding,monitorCancellation,type EnvironmentCheck,type SessionBinder,type RecordStore} from '@wombat/runtime';
import {collectInputs,inputIdentities,outsideProject,safeFile,type WorkspaceService} from '@wombat/workspace';
import type {EvaluationStorage} from '../storage.js';
import type {Evaluator} from '../ports/evaluator.js';
import type {DeterministicScorer} from '../ports/scorer.js';
import {CoreError,type EvaluationCriterionResult} from '../contracts.js';
import {commandEvidence} from './command-evidence.js';
import {taskDesign} from './design.js';
import {invalid,conflict,replan} from './records.js';

import {boundaries,changeOutcome,criteria,verification,type Task} from './instruction-checks.js';

type Plan={changeId:string;revision:string;goal:string;model:string;scope:'once'|'reuse';files:string[];requires:string[];tasks:Task[]};
type Result={profileSha256?:string;harnessSha256?:string|null;traceSha256?:string;trialId:string;key:string;thread:string;checks:EvaluationCriterionResult[];outputSha256:string;violations:string[];complete:boolean;assignmentVerified:boolean;loaded:boolean;events:{commandSha256:string;exitCode?:number}[]};
type Slot={task:number;side:'baseline'|'candidate';key:string;result?:Result};
type Active={trialId:string;index:number;cancel?:boolean};
type RecordData={version:2;maxSessions:number;sessions:number;usage:Usage[];failure?:string;id:string;project:string;plan:Plan;target:string;activationVersion:number;created:string;
  signature:string;inputsSha256:string;environment:EnvironmentBinding;slots:Slot[];active?:Active;cancelled?:boolean};
type Ports={workspace:Pick<WorkspaceService,'candidateForEvaluation'>;method:Evaluator;scorer:DeterministicScorer & {
  judgeOutput(task:Task,before:string,output?:string):{checks:EvaluationCriterionResult[];violations:string[]};
};environment:EnvironmentCheck;agent?:SessionBinder;execute?:TrialRunner;
  supports(target:string):boolean;checkPolicy(model:string,sessions:number):void};
const kind='native-trial';
const text=(s:unknown,n=4096):s is string=>typeof s==='string'&&!!s.trim()&&!s.includes('\0')&&s.length<=n;
const list=(v:unknown,n:number):v is string[]=>Array.isArray(v)&&v.length<=n&&v.every(s=>text(s,256))&&new Set(v).size===v.length;
const keys=(obj:object,names:string)=>Object.keys(obj).every(k=>names.split(' ').includes(k));
const commandList=(v:unknown):v is string[]=>list(v,12)&&v.every(s=>!/[;\n\r|&]/.test(s));
const hasTask=(t:unknown):t is Task=>object(t)&&keys(t,'title prompt output protectedText requiredText commands finalCommands partialCommands forbiddenCommands')&&
  text(t.title,128)&&text(t.prompt)&&text(t.output,256)&&list(t.protectedText,12)&&text(t.requiredText,256)&&
  commandList(t.commands)&&(t.finalCommands===undefined||commandList(t.finalCommands)&&t.finalCommands.every(c=>Array.isArray(t.commands)&&t.commands.includes(c)))&&
  (t.partialCommands===undefined||commandList(t.partialCommands)&&t.commands.length===1&&!t.partialCommands.includes(t.commands[0]))&&
  (t.forbiddenCommands===undefined||commandList(t.forbiddenCommands)&&t.forbiddenCommands.every(c=>Array.isArray(t.commands)&&!t.commands.includes(c)));
export function trialPlan(p:unknown):Plan {
  if(!object(p)||!keys(p,'changeId revision goal model scope files requires tasks')||!text(p.changeId)||!scopedId.test(p.changeId)||
    !text(p.revision)||!/^[0-9a-f]{64}$/.test(p.revision)||!text(p.goal,512)||!text(p.model,128)||
    (p.scope!=='once'&&p.scope!=='reuse')||!list(p.files,32)||!list(p.requires,12)||!Array.isArray(p.tasks)||
    !(p.scope==='once'?[1]:[2,3]).includes(p.tasks.length)||!p.tasks.every(hasTask)||
    p.tasks.some((t,i)=>!list(p.files,32)||!p.files.includes(safeFile(t.output))||
      (i===2?!t.forbiddenCommands?.length:!t.commands.length||!!t.forbiddenCommands?.length))||
    p.tasks.length>1&&!p.tasks[1].protectedText.length||
    new Set(p.tasks.map(t=>t.prompt)).size!==p.tasks.length||new Set(p.tasks.map(t=>t.title)).size!==p.tasks.length)
    throw invalid('Provide the original task, a distinct protected adjacent task for reuse and optionally an outside task with forbiddenCommands.');
  return {changeId:p.changeId,revision:p.revision,goal:p.goal,model:p.model,scope:p.scope,files:p.files,requires:p.requires,tasks:p.tasks};
}

function decode(db:RecordStore,project:string,id:string){
  const row=db.read(kind,id);
  if(!row)throw new CoreError('EVALUATION_NOT_FOUND','Select a trial in the current project.');
  const v=row.value;
  if(!object(v)||v.version!==2||v.id!==id||v.project!==project||!scopedId.test(id)||!Array.isArray(v.slots)||
    v.slots.length!==trialPlan(v.plan).tasks.length*2||!v.slots.every(s=>object(s)&&Number.isSafeInteger(s.task)&&
      ['baseline','candidate'].includes(String(s.side))&&text(s.key))||
    v.active!==undefined&&(!object(v.active)||!text(v.active.trialId)||!scopedId.test(v.active.trialId)||
      !v.active.trialId.startsWith(id.slice(0,13))||!Number.isSafeInteger(v.active.index)))
    throw new CoreError('INVALID_RECORD','Damaged or unsupported instruction trial record.');
  const tasks=trialPlan(v.plan).tasks;
  const seen=new Set<string>();
  const malformed=()=>new CoreError('INVALID_RECORD','Inconsistent trial evidence.');
  if(!text(v.target)||!text(v.created)||!Number.isSafeInteger(v.activationVersion)||!text(v.signature)||!text(v.inputsSha256)||
    !Number.isSafeInteger(v.maxSessions)||Number(v.maxSessions)>v.slots.length||!Number.isSafeInteger(v.sessions)||
    Number(v.sessions)<0||Number(v.sessions)>Number(v.maxSessions)||!Array.isArray(v.usage)||
    !v.usage.every(u=>object(u)&&(u.status==='observed'||u.status==='unavailable')&&
      Object.entries(u).every(([k,n])=>k==='status'||['input','cached','output','reasoning','total'].includes(k)&&Number.isSafeInteger(n)&&Number(n)>=0))||
    v.usage.length+Number(!!v.active)!==v.sessions||v.active!==undefined&&(Number(v.active.index)<0||Number(v.active.index)>=v.slots.length))throw malformed();
  for(const [index,slot] of v.slots.entries()){
    const task=tasks[slot.task];
    if(!task||seen.has(slot.task+slot.side))throw malformed();
    seen.add(slot.task+slot.side);
    const result=slot.result;
    if(result===undefined)continue;
    const ids=criteria(task).map(c=>c.criterionId);
    if(!object(result)||[result.profileSha256,result.traceSha256,result.harnessSha256??undefined].some(h=>
      h!==undefined&&(typeof h!=='string'||!/^[a-f0-9]{64}$/.test(h)))||!Array.isArray(result.events)||result.events.length>64||result.events.some(e=>
      !object(e)||!text(e.commandSha256)||!/^\w{64}$/.test(e.commandSha256)||e.exitCode!==undefined&&!Number.isInteger(e.exitCode))||
      !text(result.trialId)||!scopedId.test(result.trialId)||!result.trialId.startsWith(id.slice(0,13))||
      result.key!==slot.key||!text(result.thread)||seen.has(result.thread)||v.active?.index===index||
      typeof result.assignmentVerified!=='boolean'||typeof result.loaded!=='boolean'||typeof result.complete!=='boolean'||!list(result.violations,12)||
      !Array.isArray(result.checks)||result.checks.length!==ids.length||
      result.checks.some((c,i)=>!object(c)||ids[i]!==c.criterionId||!['pass','fail','unconfirmed'].includes(String(c.status))))throw malformed();
    seen.add(result.thread);
  }
  // The version, workspace, plan and record identities were checked at the storage boundary.
  return {value:v as RecordData,version:row.version};
}

function summary(record:RecordData){
  const {id,plan,target,created,slots,active,cancelled,activationVersion}=record;
  let veto=false,improved=false,missing=false;
  const tasks=plan.tasks.map((task,index)=>{
    const side=(name:Slot['side'])=>slots.find(s=>s.task===index&&s.side===name)?.result;
    const baseline=side('baseline'),candidate=side('candidate');
    const valid=(side?:Result)=>side?.assignmentVerified&&side.loaded&&side.complete;
    const paired=!!(valid(baseline)&&valid(candidate)&&baseline?.profileSha256&&baseline.profileSha256===candidate?.profileSha256);
    if(!paired)missing=true;
    if(candidate?.assignmentVerified&&candidate.loaded&&candidate.violations.length)veto=true;
    const comparisons=criteria(task).map(({criterionId,label},i)=>{
      const before=baseline?.checks[i],after=candidate?.checks[i];
      const outcome=changeOutcome(before?.status,after?.status,paired);
      if(outcome==='unconfirmed')missing=true;
      if(outcome==='regressed'||candidate?.assignmentVerified&&candidate.loaded&&after?.status==='fail'&&
        (after.evidence==='artifact'||criterionId.startsWith('forbidden-')))veto=true;
      if(outcome==='improved'&&index===0)improved=true;
      return {criterionId,label,outcome};
    });
    const commands=task.commands.map(c=>/^(?:(?:bash|sh) )?(?:[\w./-]+\/)?install\.sh -h$/.test(c)?'default_help':
      /^(?:(?:bash|sh) )?(?:[\w./-]+\/)?install\.sh --help$/.test(c)?'long_help':/^bash -n /.test(c)?'syntax':'other');
    const checked=(result?:Result)=>{
      if(!result)return;
      const pluginHelp=task.commands.some((cmd,i)=>commands[i]==='default_help'&&result.events.some(event=>
        event.exitCode!==undefined&&event.commandSha256===digest(cmd.slice(0,-3)+' --codex -h')));
      return {...result,pluginHelp};
    };
    return {title:task.title,output:task.output,commands,comparisons,paired,promptSha256:digest(task.prompt),
      role:index===0?'original':index===1?'adjacent':'outside',baseline:checked(baseline),candidate:checked(candidate)};
  });
  const done=slots.filter(s=>s.result).length;
  const recommendation=veto?'keep_original':missing||plan.scope==='once'?'need_evidence':improved&&slots.every(s=>
      s.side==='baseline'||s.result?.checks.every(c=>c.status==='pass'))?'adopt':'keep_original';
  const state=active?.cancel?'cancelling':cancelled?'cancelled':record.failure?'failed':active?'running':done===slots.length?'completed':'ready';
  return {id,changeId:plan.changeId,revision:plan.revision,activationVersion,target,goal:plan.goal,created,scope:plan.scope,
    agent:'codex',executor:'agent-cli',models:[plan.model],execution:state,failure:record.failure,
    ticket:state==='ready'?fingerprint([id,slots.find(s=>!s.result)?.key]):undefined,
    budget:{maxSessions:record.maxSessions,sessions:record.sessions,trialTimeoutMs:defaultTrialTimeoutMs},
    usage:sumUsage(record.usage),plannedSessionsRemaining:record.maxSessions-record.sessions,planned:slots.length,executed:done,remaining:slots.length-done,
    taskCount:tasks.length,checkCount:plan.tasks.reduce((n,t)=>n+criteria(t).length,0),
    inputsSha256:record.inputsSha256,environmentSha256:record.environment.fingerprint,outsideTested:!!tasks[2]?.paired&&tasks[2].comparisons.every(c=>c.outcome!=='unconfirmed'),
    recommendation,tasks,active:active?.trialId};
}

export function instructionReport(store:EvaluationStorage,project:string,id:string){
  if(!scopedId.test(id))return;
  const ws=store.files.locate(id);
  if(!ws||ws.project!==project)return;
  return store(ws,db=>db.read(kind,id)?summary(decode(db,project,id).value):undefined);
}

export function trialSearch(store:EvaluationStorage,project:string,goal?:string,target?:string){
  if(!text(goal,512)&&!text(target,256))throw invalid('Supply a goal or a target file.');
  const ws=store.files.open(project);
  return store(ws,db=>db.ids(kind).flatMap(id=>{
    const r=decode(db,project,id).value;
    if(goal&&!r.plan.goal.toLowerCase().includes(goal.toLowerCase())||target&&target!==r.target)return [];
    const {tasks,...overview}=summary(r);
    return [overview];
  }).sort((a,b)=>b.created.localeCompare(a.created)).slice(0,20));
}


export type TrialSummary=ReturnType<typeof summary>;

// Select only the reviewed activation. A later veto or incomplete additional scope cannot
// be hidden by passing an older successful reference.
export function instructionProof(store:EvaluationStorage,project:string,changeId:string,revision:string,activationVersion:number){
  const ws=store.files.locate(changeId);
  if(!ws||ws.project!==project)return;
  return store(ws,db=>{
    const matching=db.ids(kind).map(id=>decode(db,project,id).value).filter(r=>
      r.plan.changeId===changeId&&r.plan.revision===revision&&r.activationVersion===activationVersion);
    if(!matching.length)return undefined;
    const candidates=matching.filter(r=>!r.cancelled&&!r.failure&&r.plan.scope==='reuse');
    if(!candidates.length||matching.some(r=>r.active||summary(r).recommendation==='keep_original')||
       candidates.some(r=>summary(r).recommendation!=='adopt'))
      throw new CoreError('CHANGE_UNVERIFIED','Resolve verification gaps or scope violations before adoption.');
    const [r]=candidates.sort((a,b)=>a.created.localeCompare(b.created));
    const trial=r.slots.find(s=>s.side==='candidate')?.result;
    if(!trial)throw replan();
    const reference={evaluationId:r.id,runId:r.id.slice(13),trialId:trial.trialId,assessmentId:fingerprint(r.slots)};
    return {reference,verified:{project,changeId,revision,activationVersion,evaluationId:r.id},
      checkInputs(workspace:Ports['workspace']){
        const candidate=workspace.candidateForEvaluation(changeId,revision);
        if(candidate.project!==project||candidate.activationVersion!==activationVersion||candidate.target!==r.target)throw replan();
        for(const trial of candidates){
          const current=inputIdentities(collectInputs(store.files,candidate,trial.plan.files));
          if(fingerprint(current)!==trial.inputsSha256)throw replan();
        }
      }};
  });
}

export async function instructionTrial(store:EvaluationStorage,ports:Ports,project:string,verb:string,body:Record<string,unknown>,signal:AbortSignal){
  const io=store.files;
  outsideProject(io,project);
  const ws=io.open(project);
  const current=(id:string)=>store(ws,db=>decode(db,project,id));
  const save=(v:RecordData,expected:number)=>store(ws,db=>db.save(kind,v.id,v,expected));
  const prior=verb==='preview'||verb==='start'?undefined:current(text(body.id)?body.id:'');
  const plan=prior?.value.plan??trialPlan(body.plan);
  const {tasks,changeId,revision,model}=plan;
  if(prior&&verb==='cancel'){
    if(prior.value.cancelled||prior.value.failure||prior.value.active?.cancel)return summary(prior.value);
    if(prior.value.active)prior.value.active.cancel=true;
    else if(prior.value.slots.some(s=>!s.result))prior.value.cancelled=true;
    save(prior.value,prior.version);
    return summary(prior.value);
  }
  if(prior){
    if(verb!=='next'||!text(body.ticket))throw invalid('Use the next ticket from the saved run.');
    const status=summary(prior.value);
    // A duplicate request must never consume the next session.
    if(status.ticket!==body.ticket){
      if(prior.value.slots.some(s=>fingerprint([prior.value.id,s.key])===body.ticket))return status;
      throw conflict('Unknown trial ticket.');
    }
  }
  const candidate=ports.workspace.candidateForEvaluation(changeId,revision);
  if(candidate.project!==project)throw replan();
  if(candidate.additionalFiles?.length||candidate.companions?.length)
    throw invalid('Direct trials cannot isolate a multi-file revision. Preview the complete Harness with evaluation plan.');
  const {target,activationVersion}=candidate;
  safeFile(target);
  if(!ports.supports(target))throw invalid('Direct trials require AGENTS.md. For a Skill use skill evaluate for loading and evaluation plan for delivery.');
  const dir=path.dirname(target);
  if(tasks.some(t=>dir!=='.'&&!t.output.startsWith(dir+'/')))throw invalid('Choose an output within the instruction scope.');
  const inputs=collectInputs(io,candidate,plan.files);
  if(inputs.some(i=>ports.supports(i.path)&&path.dirname(i.path)===dir))
    throw invalid('The selected instruction file must be the only instruction source in its directory.');
  if(tasks.some(t=>t.commands.some(c=>/^node\s/.test(c.trim())))&&!plan.requires.includes('node'))
    throw invalid('Declare node in requires for a Node.js test.');
  if(!ports.agent)throw new CoreError('CAPABILITY_UNAVAILABLE','Missing Agent CLI.');
  ports.checkPolicy(model,0);
  const {binding,environment}=await bind({probe:io.probe,environment:ports.environment},ports.agent,
    {project,model,requires:plan.requires},signal);
  const base={project,target,goal:plan.goal,model,environment:environment.fingerprint,
    agent:fingerprint(binding),inputs:inputIdentities(inputs),method:3,interactionSha256};
  const signature=fingerprint({...base,plan,activationVersion});
  const variants=taskDesign(ports.method,{mode:'compare',reuseBaseline:false,probe:false,content:false,blind:false}).variants;
  const slots=tasks.flatMap((task,i)=>variants.map(side=>({task:i,side,key:fingerprint({...base,task,side,
    content:side==='baseline'?candidate.baseline:candidate.candidate,...side==='candidate'?{revision}:{}})})));
  if(!prior){
    return store(ws,db=>{
      const existing=db.ids(kind).map(id=>decode(db,project,id).value);
      const previous=existing.find(r=>r.signature===signature&&!r.cancelled&&!r.failure);
      const saved=existing.flatMap(r=>r.slots.flatMap(s=>s.result?.loaded&&s.result.assignmentVerified&&s.result.complete?[s.result]:[]));
      const pending=slots.map(s=>({...s,result:saved.find(r=>r.key===s.key)}));
      const record:RecordData=previous??{version:2,id:io.workspaceRecordId(project),project,plan,target,activationVersion,
        created:new Date().toISOString(),environment,signature,inputsSha256:fingerprint(base.inputs),slots:pending,
        maxSessions:pending.filter(s=>!s.result).length,sessions:0,usage:[]};
      const overview=summary(record);
      signal.throwIfAborted();
      ports.checkPolicy(model,record.maxSessions);
      const preview=fingerprint([signature,record.slots.map(s=>s.result?.trialId??null),record.maxSessions,record.sessions]);
      if(verb==='preview')return {preview,target,revision,agent:'codex',model,executor:'agent-cli',materials:[target,...base.inputs.map(i=>i.path)],
        cwd:dir,versions:['baseline','candidate'],tasks:tasks.map(t=>t.title),remaining:overview.remaining,reviews:0,scope:plan.scope,
        checks:tasks.map(criteria),inputsSha256:record.inputsSha256,environmentSha256:environment.fingerprint,
        rounds:1,transfer:['task prompt','version instructions','approved files'],budget:overview.budget,estimatedTokens:null};
      if(verb!=='start'||body.preview!==preview)throw replan();
      if(!previous)db.save(kind,record.id,record,0);
      return overview;
    });
  }
  const {value:r,version}=prior;
  if(signature!==r.signature||r.slots.some((s,i)=>s.key!==slots[i]?.key))throw replan();
  if(!ports.execute)throw new CoreError('CAPABILITY_UNAVAILABLE','Missing trial runner.');
  ports.checkPolicy(model,r.maxSessions);
  if(r.sessions>=r.maxSessions)throw new CoreError('SESSION_LIMIT','Preview the remaining work before continuing.');
  const index=r.slots.findIndex(s=>!s.result);
  const slot=r.slots[index],task=tasks[slot.task];
  const source=inputs.find(i=>i.path===task.output);
  if(!source)throw replan();
  const expected=slot.side==='baseline'?candidate.baseline:candidate.candidate;
  const trialId=io.workspaceRecordId(project);
  signal.throwIfAborted();
  // Reserve under the record version before dispatch. Cancellation can update the
  // record while the runner is working, so settle against the latest version.
  r.active={index,trialId};
  r.sessions++;
  save(r,version);
  const control=monitorCancellation(()=>current(r.id).value.active?.cancel?'cancel':undefined);
  const stop=AbortSignal.any([signal,control.signal]);
  let result:Result|undefined;
  let failure:string|undefined;
  let usage:Usage=missing;
  try{
    control.check();
    let events:SessionTurn['events'];
    let details:NonNullable<SessionTurn['details']>['commands']|undefined;
    const execution=await ports.execute({
      agent:'codex',model,settings:{},binding,
      task:{prompt:task.prompt,directory:dir==='.'?undefined:dir,inputs,outputs:[task.output]},
      harness:{target,text:expected},
      environment:{binding:environment,project,reviewInputs:false,overlay:[],timeoutMs:defaultTrialTimeoutMs},
    },{
      signal:stop,deadline:performance.now()+defaultTrialTimeoutMs,location:io.trialSandbox(trialId),
      capture:(name,partial)=>captureArtifact(io,{inputs:base.inputs},trialId,name,partial),
      seal:(turn,env)=>{
        events=turn.events;
        details=turn.details?.commands;
        return archiveTrace(io,trialId,turn,inputs,target,expected,env);
      },
    });
    usage=execution.usage??missing;
    const {trace,threadId,turnId,actual}=execution;
    if(execution.status!=='completed')failure=execution.reason??'EVALUATION_EXECUTION_FAILED';
    else if(!threadId||!turnId||r.slots.some(s=>s.result?.thread===threadId)||trace.environmentSha256!==environment.fingerprint||
      actual?.agent!=='codex'||actual.model!==model)failure='ISOLATION_UNCONFIRMED';
    else{
      const live=ports.workspace.candidateForEvaluation(changeId,revision);
      if(live.activationVersion!==activationVersion||live.project!==project||live.target!==target||
        fingerprint(inputIdentities(collectInputs(io,live,plan.files)))!==r.inputsSha256)throw replan();
      const loaded=trace.harness?.status===(expected===null?'absent':'observed')&&
        trace.harness.sources.length===(expected===null?0:1);
      const file=execution.artifacts[0];
      const before=source.bytes.toString('utf8');
      const output=file.status==='unchanged'?before:reviewText(io,trialId,execution.artifacts,task.output);
      const commands=commandEvidence(execution.commands,details);
      const checks=ports.scorer.judge(task.commands.map((command,i)=>({id:'command-'+(i+1),kind:'command',purpose:'improve',command})),
        {...execution,commands,traceComplete:trace.complete},[]);
      const artifact=ports.scorer.judgeOutput(task,before,output);
      result={trialId,key:slot.key,thread:threadId,loaded,profileSha256:fingerprint(actual),
        harnessSha256:trace.harness?.sha256,traceSha256:trace.detailSha256,assignmentVerified:execution.submittedSha256===digest(task.prompt),complete:trace.complete,
        checks:[...verification(task,checks,commands,events,trace.complete),...artifact.checks,...boundaries(task,commands,trace.complete)],outputSha256:file.sha256??'',violations:artifact.violations,
        events:commands.filter(c=>c.phase==='finished').map(({commandSha256,exitCode})=>({commandSha256,exitCode})).slice(0,64)};
    }
  }catch(error){
    failure=error instanceof CoreError?error.code:'EVALUATION_EXECUTION_FAILED';
  }finally{control.close();}
  return store(ws,db=>{
    const {value,version}=decode(db,project,r.id);
    if(value.active?.trialId!==trialId)throw conflict('Trial ownership changed.');
    if(value.active.cancel||stop.aborted)value.cancelled=true;
    else if(result)value.slots[index].result=result;
    else value.failure=failure??'EVALUATION_EXECUTION_FAILED';
    value.usage.push(usage);
    delete value.active;
    db.save(kind,r.id,value,version);
    return summary(value);
  });
}
