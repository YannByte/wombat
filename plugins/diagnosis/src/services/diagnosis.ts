import {indexDiagnosis} from './latest.js';
import {shortlist} from '../domain/shortlist.js';
import {validSnapshot,type Snapshot} from '../domain/explore.js';
import type {CheckPorts} from './check.js';
import {delivery} from '../domain/prompts.js';
import {randomUUID} from 'node:crypto';
import {attributionHandoff,type AttributionFiles,type Stage} from './attribution-handoff.js';
import {CoreError,type Command,type DiagnosisResult,type DiagnosisDetail,type CheckResult,type AgentId} from '../contracts.js';
import {isDiagnosisResult} from '../generated/validate-records.js';
import {digest,object,type SessionUsage,type StructuredCall,type CallContext} from '@wombat/runtime';
import {sessionEvidence} from '../domain/session-evidence.js';
import {selection,screeningInput,screeningContract,investigation,inquiryLoop,inquiryLimit,configurationEvidence,type Investigation} from '../domain/inquiry.js';
import {currentFiles} from '../domain/leads.js';
import type {HistorySource,ExecutionRecord,WorkspaceFacts} from '@wombat/workspace';
import type {DiagnosisStorage} from '../storage.js';
import {hash,trace,layers,staticLayers,semanticInput,semanticLinks,semanticContract,attachSemanticLinks,type ExecutionTrace} from '../domain/trace.js';
import {observe} from '../domain/behavior.js';
import {taskBehavior,type Adoption} from '../domain/task-behavior.js';
import {eligible,attribute,groupingScopes,groupingInput,groupingContract,verifyGrouping,type Grouping} from '../domain/attribution.js';
import {stageExperiment,stageFacts} from '../domain/stage-experiment.js';
import {classify,recentPriority} from '../domain/priority.js';
import {publishReview} from './reviewed-report.js';
import {consolidate,reportEvidence} from '../domain/consolidate.js';
import {readCheck,checkFindings} from './records.js';

type Request=Extract<Command,{action:'diagnose'}>;
type Query=Extract<Command,{action:'diagnosis_show'|'diagnosis_issues'|'diagnosis_draft'|'diagnosis_recheck'}>;
type Read=(agent:AgentId)=>HistorySource|undefined;
type Bind=(agent:AgentId,model:string,signal:AbortSignal,cap:number)=>Promise<{call:StructuredCall;context:CallContext}>;
const invalid=()=>new CoreError('INVALID_ARGUMENT','Invalid diagnosis scope or reference.');
const conflict=()=>new CoreError('CHECK_CONFLICT','The original evidence is unavailable or changed.');
function guard(signal:AbortSignal){
  if(signal.aborted)throw new CoreError('CANCELLED','Diagnosis cancelled.');
}
export function scope(request:Request,now:number){
  const {history,sourceRefs,receiptId,model,maxSessions,mode,maxTurns,maxTokens,taskTokens,timeoutMs,action,...rest}=request;
  const agent=rest.configurationAgents?.[0];
  if(receiptId!==undefined&&(!receiptId.trim()||!history&&!sourceRefs)||history!==undefined&&(!/^[1-9]\d*d$/.test(history)||sourceRefs)||
    (history||sourceRefs)&&(rest.configurationAgents?.length!==1||rest.candidate)||
    model!==undefined&&(!model.trim()||/[\x00-\x1f\x7f]/.test(model)||!history&&!sourceRefs)||
    [maxSessions,mode,maxTurns,maxTokens,taskTokens,timeoutMs].some(x=>x!==undefined)&&!model)throw invalid();
  const from=history?now-Number(history.slice(0,-1))*86400000:undefined;
  if(from!==undefined&&(!Number.isSafeInteger(from)||!Number.isFinite(new Date(from).getTime())))throw invalid();
  return {check:{...rest,action:'check' as const},agent,from,cap:model?Math.min(maxSessions??1,100):0};
}

function diagnosisMode(request:Request){
  return request.mode??(request.history?'selective':'full');
}

export function previewDiagnosis(request:Request) {
  const {cap}=scope(request,Date.now());
  const {project,configurationAgents,rules,history,sourceRefs,model}=request;
  return {project,configurationAgents,rules,history,sourceRefs:sourceRefs?.length,receiptId:request.receiptId,model,maxSessions:cap,...model?{mode:diagnosisMode(request),budget:budget(request,cap)}:{}};
}
async function collect(project:string,source:HistorySource|undefined,agent:AgentId|undefined,from:number|undefined,
    until:number,refs:string[]|undefined,signal:AbortSignal,completedOnly=false){
  const history:DiagnosisResult['history']={status:'not_requested',tasks:[],completed:0,excerpts:0,excluded:[],outcomes:[]};
  const records:ExecutionRecord[]=[];
  if(from===undefined&&!refs)return {history,records};
  if(!agent||!source)throw new CoreError('CAPABILITY_UNAVAILABLE','No history source for this agent.');
  history.agent=agent;
  let input:ExecutionRecord[]=[];
  const excluded:Record<string,number>={};
  if(from!==undefined){
    history.from=new Date(from).toISOString();history.until=new Date(until).toISOString();history.zone='UTC';
    const batch=await source.window(project,from,until,signal);
    Object.assign(excluded,batch.excluded);
    if(batch.unavailable)history.status='unavailable';
    input=batch.records.sort((a,b)=>(b.ended??0)-(a.ended??0)||a.id.localeCompare(b.id));
  } else for(const ref of new Set(refs)){
    guard(signal);
    const {records:selected,excluded:skipped}=await source.selected(project,ref,signal);
    for(const [reason,count] of Object.entries(skipped))excluded[reason]=(excluded[reason]??0)+count;
    if(!selected.length||input.length+selected.length>2048)throw invalid();
    input.push(...selected);
  }
  const full=new Set(input.filter(r=>!r.reference.includes('#')).map(r=>r.reference));
  if(input.some(r=>r.reference.includes('#')&&full.has(r.reference.split('#')[0])))throw invalid();
  const counted=new Set<string>();
  const seen=new Map<string,ExecutionRecord>(),ambiguous=new Set<string>();
  for(const item of input){
    if(item.trial&&from!==undefined){excluded.TRIAL_OR_SUBAGENT=(excluded.TRIAL_OR_SUBAGENT??0)+1;continue;}
    if(from!==undefined&&(item.ended===undefined||item.ended<from||item.ended>=until))throw invalid();
    if(completedOnly&&from!==undefined&&item.outcome!=='completed'){
      excluded.NOT_COMPLETED=(excluded.NOT_COMPLETED??0)+1;
      continue;
    }
    const prior=seen.get(item.id);
    if(prior&&prior.version!==item.version)ambiguous.add(item.id);
    else if(!prior)seen.set(item.id,item);
  }
  if(ambiguous.size)excluded.AMBIGUOUS_VERSION=ambiguous.size;
  for(const [id,item] of seen){
    if(ambiguous.has(id))continue;
    // A known command result alone cannot identify a comparable task. Count
    // missing goals once, after window selection and version deduplication.
    // Sealed trials have independent criteria and never enter history totals.
    if(!item.trial&&(!item.goal.trim()||item.gaps.includes('GOAL_UNKNOWN'))){
      excluded.GOAL_UNKNOWN=(excluded.GOAL_UNKNOWN??0)+1;
      continue;
    }
    if(records.length>=2048){excluded.TASK_LIMIT=(excluded.TASK_LIMIT??0)+1;continue;}
    records.push(item);
    if(item.trial){history.trials=(history.trials??0)+1;continue;}
    if(item.ended===undefined){history.excerpts++;continue;}
    if(counted.has(item.taskId??item.id))continue;
    counted.add(item.taskId??item.id);
    history.completed++;
    const total=history.outcomes.find(entry=>entry.outcome===item.outcome);
    if(total)total.tasks++;else history.outcomes.push({outcome:item.outcome,tasks:1});
  }
  history.excluded=Object.entries(excluded).map(([reason,count])=>({reason,count}));
  if(history.status!=='unavailable')history.status=history.excerpts||history.excluded.some(e=>!['OUTSIDE_WINDOW','ACTIVE','TRIAL_OR_SUBAGENT','NOT_COMPLETED'].includes(e.reason))
    ?'partial':records.length?'observed':'empty';
  return {history,records};
}

function budget(request:Request,cap:number){
  return {sessions:cap,maxTurns:request.maxTurns??6,timeoutMs:request.timeoutMs??90000,
    maxTokens:request.maxTokens,taskTokens:request.taskTokens};
}
export async function analyze(views:ExecutionTrace[],request:Request,cap:number,bind:Bind,signal:AbortSignal,files?:ReturnType<typeof currentFiles>,snapshot?:Snapshot){
  const analysis:DiagnosisResult['analysis']={status:'not_requested',sessions:0,attempts:[],uncovered:[]};
  const observations=views.map(observe),groups:Grouping[]=[];
  files?.attach(observations.flat());
  const {model,configurationAgents}=request;
  const mode=diagnosisMode(request);
  const automatic=mode==='selective'&&!request.mode;
  if(request.history||request.sourceRefs)analysis.shortlist=shortlist(views,observations,snapshot,files?.declaredChildren);
  if(snapshot)for(const pick of analysis.shortlist?.picks??[]){
    const order=stageFacts(pick,views,snapshot);
    if(order)pick.order=order;
  }
  if(!model)return {analysis,details:observations.flat(),groups};
  const limits=budget(request,cap);
  const deadline=AbortSignal.any([signal,AbortSignal.timeout(limits.timeoutMs)]);
  const candidates=views.map((view,index)=>({view,index})).filter(j=>eligible(j.view));
  const complete=new Set<string>(),deferred=new Set<string>();
  analysis.skipped=views.filter(v=>!eligible(v)).map(v=>v.execution);
  analysis.model=model;analysis.mode=mode;analysis.budget=limits;analysis.investigations=[];
  analysis.status=candidates.length?'completed':'partial';
  const picks=analysis.shortlist?.picks??[];
  // Automatic history review uses the same ordered questions as the Native handoff.
  // Only explicit screening may spend sessions exploring other executions.
  const jobs=mode==='full'?candidates:picks.slice(0,cap).flatMap(p=>candidates.find(j=>j.view.execution===p.execution)??[]);
  analysis.selected=jobs.map(j=>j.view.execution);
  analysis.reviewed=[];
  if(automatic&&!jobs.length){
    analysis.stop=analysis.shortlist?.considered?'NO_CANDIDATES':'INSUFFICIENT_EVIDENCE';
    if(!analysis.shortlist?.considered)analysis.status='partial';
    return {analysis,details:observations.flat(),groups};
  }
  const spent=()=>analysis.attempts.reduce((n,a)=>n+(a.usage?.total??0),0);
  function available(){
    if(deadline.aborted)analysis.stop='DEADLINE';
    else if(analysis.sessions>=cap||analysis.attempts.length>=cap)analysis.stop='SESSION_LIMIT';
    else if(limits.maxTokens!==undefined){
      if(analysis.attempts.some(a=>a.usage?.total===undefined&&a.reason!=='ROLE_INPUT_LIMIT'))analysis.stop='USAGE_UNKNOWN';
      else if(spent()>=limits.maxTokens)analysis.stop='TOKEN_LIMIT';
    }
    return !analysis.stop;
  }
  try{
    if(candidates.length){
      const {call,context}=await bind(configurationAgents![0],model,deadline,cap);
      const ctx={...context,signal:deadline,maxAttempts:1 as const,reserveSession(){
        if(!available())throw new CoreError('SESSION_LIMIT','Diagnosis session limit.');
        analysis.sessions++;
      }};
      if(request.mode==='selective'){
        const selectedTasks=new Set(jobs.map(j=>j.view.task));
        analysis.screened=jobs.map(j=>j.view.execution);
        const remaining=candidates.filter(j=>!selectedTasks.has(j.view.task));
        for(let start=0;start<remaining.length&&cap-jobs.length-analysis.sessions>0&&available();){
          // Preserve room for deep work if another screening batch would exhaust the budget.
          if(cap-Math.max(analysis.sessions,analysis.attempts.length)<=jobs.length+1)break;
          const batch=remaining.slice(start,start+32),items=batch.map(j=>j.view);
          const input=screeningInput(items);
          // Leave room for the role contract and transport inside the 128 KiB envelope.
          while(items.length>1&&Buffer.byteLength(JSON.stringify(input))>120*1024){
            input.executions.pop();items.pop();
          }
          start+=items.length;
          const decision=await call(ctx,analysis.attempts,'triage',input,screeningContract,v=>selection(items,v));
          if(!decision){analysis.status='partial';continue;}
          analysis.screened.push(...decision.screened);
          for(const id of decision.selected){
            const job=batch.find(j=>j.view.execution===id)!;
            if(!selectedTasks.has(job.view.task)){selectedTasks.add(job.view.task);jobs.push(job);}
          }
          for(const id of decision.screened)if(!decision.selected.includes(id))deferred.add(id);
        }
      }
      analysis.selected=jobs.map(j=>j.view.execution);
      for(const {index,view} of jobs){
        const input=semanticInput(view);
        if(!input)continue;
        const room=cap-Math.max(analysis.sessions,analysis.attempts.length)>jobs.length;
        const result=room&&available()?await call(ctx,analysis.attempts,'trace',input,semanticContract,
          value=>semanticLinks(input,value)):undefined;
        if(!attachSemanticLinks(view,result))analysis.status='partial';
        observations[index]=observe(view);
        files?.attach(observations[index]);
      }
      // Only run independent automatic picks together when each has a
      // disjoint reservation. Keep explicit screening and shared budgets serial.
      const parallel=automatic&&jobs.length>1&&jobs.length<=cap-Math.max(analysis.sessions,analysis.attempts.length)&&
        (limits.maxTokens===undefined||limits.taskTokens!==undefined&&
          limits.taskTokens*jobs.length<=limits.maxTokens-spent());
      const usage=new Map<string,number>();
      const attempts=jobs.map(():typeof analysis.attempts=>[]);
      const investigate=async({index,view}:typeof jobs[number],position:number)=>{
        if(!available())return;
        const pick=picks.find(p=>p.execution===view.execution);
        const pack=investigation(view,configurationEvidence(view,observations[index],files?.configuration),snapshot,pick);
        const {blocks,contract,inspection}=pack;
        const session=sessionEvidence(pack);
        const data=session.summary;
        const serialized=JSON.stringify(data);
        const log:Investigation={execution:view.execution,turns:0,reads:[],bytes:0,
          inputDigest:digest(serialized),inputBytes:Buffer.byteLength(serialized)};
        analysis.investigations!.push(log);
        const left=Math.min(limits.taskTokens??Infinity,(limits.maxTokens??Infinity)-spent());
        const limit=Number.isFinite(left)?left:undefined;
        const advance=inquiryLoop(blocks,log,limits.maxTurns,limit);
        const prompt=delivery(contract,limits.maxTurns);
        const records=parallel?attempts[position]:analysis.attempts;
        const canContinue=(turn:SessionUsage)=>{
          if(deadline.aborted)return false;
          if(!parallel||limits.maxTokens===undefined)return true;
          if(turn.status!=='observed'||turn.total===undefined)analysis.stop='USAGE_UNKNOWN';
          else{
            usage.set(view.execution,turn.total);
            if(spent()+[...usage.values()].reduce((sum,n)=>sum+n,0)>=limits.maxTokens)analysis.stop='TOKEN_LIMIT';
          }
          return !analysis.stop;
        };
        const start=performance.now();
        const result=await call({...ctx,dispatch(bytes){
          log.firstDispatchMs??=Math.ceil(performance.now()-start);
          log.dispatched=(log.dispatched??0)+1;
          log.dispatchedBytes=(log.dispatchedBytes??0)+bytes;
        },continuation(value,turn){
          log.firstReplyMs??=Math.ceil(performance.now()-start);
          if(!canContinue(turn)&&object(value)&&Object.hasOwn(value,'inspect')){
            log.turns++;
            log.stop=analysis.stop??'DEADLINE';
            throw new CoreError(log.stop,'Investigation cannot continue.');
          }
          const next=advance(session.request(value),turn);
          // An inspect request stopped by policy is not a malformed final
          // reply. Keep the last observed usage and close the same session.
          if(inquiryLimit(log.stop))throw new CoreError(log.stop!,'Investigation limit reached.');
          if(next)return {...next,evidence:session.evidence(next.evidence)};
        },transportFailure(reason){
          log.stop??=reason;
        },invalidOutput(reason){
          if(reason!=='SESSION_INVALID_OUTPUT'){
            log.firstReplyMs??=Math.ceil(performance.now()-start);
            log.turns++;
          }
          log.stop??=reason;
        },correction(turn){
          if(canContinue(turn))return advance.repair(turn);
        }},records,'diagnoser',data,prompt,value=>{
          if(log.stop)return;
          const checked=attribute(view,observations[index],session.result(value),inspection,log.reads,reason=>{log.stop??=reason;});
          return checked&&!checked.incomplete?checked:undefined;
        });
        if(result){
          observations[index]=result.output;
          view.reviewGaps=result.gaps;
          view.inspections=result.inspections;
          log.outcome=result.evidence.size?'diagnosis':result.inspections.length?'inspected':'gaps';
          if(pick){
            log.targetCited=result.evidence.has(pick.step);
            log.sourceCited=inspection.index.some(a=>a.source===pick.source&&a.sections.some(s=>result.assets.has(s.id)));
          }
          complete.add(view.execution);
        }else{
          const attempt=records.at(-1);
          if(deadline.aborted&&!signal.aborted&&attempt?.reason==='CANCELLED')attempt.reason='ROLE_TIMEOUT';
          const reason=attempt?.reason;
          if(reason==='ROLE_INVALID_OUTPUT'&&log.stop)log.firstRejection??=log.stop;
          log.stop??=deadline.aborted?'DEADLINE':reason==='ROLE_INVALID_OUTPUT'?'NO_VALID_FINAL_RESULT':reason??'INCOMPLETE';
        }
      };
      if(parallel){
        const results=await Promise.allSettled(jobs.map(investigate));
        analysis.attempts.push(...attempts.flat());
        const failed=results.find(r=>r.status==='rejected');
        if(failed)throw failed.reason;
      }else for(const [position,job] of jobs.entries()){
        if(!available())break;
        await investigate(job,position);
      }
      const scopes=groupingScopes(views);
      const byExecution=new Map(views.map(v=>[v.execution,v]));
      for(const layer of layers){
        const group=observations.flat().filter(d=>d.layers.includes(layer)&&complete.has(d.execution));
        const compatible=group.filter(d=>d.ended&&!byExecution.get(d.execution)?.trial);
        if(new Set(compatible.map(d=>byExecution.get(d.execution)?.task)).size<2)continue;
        if(!available()||!await call(ctx,analysis.attempts,'consolidator',groupingInput(layer,compatible,scopes),groupingContract,
          value=>verifyGrouping(compatible,value,layer,groups,scopes)||undefined))analysis.status='partial';
      }
    }
  } catch(error){
    if(error instanceof CoreError&&error.code==='POLICY_DENIED')throw error;
    analysis.stop=deadline.aborted?'DEADLINE':error instanceof CoreError?error.code:'AGENT_FAILED';
    analysis.status='partial';
  }
  if(deadline.aborted)analysis.stop='DEADLINE';
  analysis.reviewed=jobs.map(j=>j.view.execution).filter(id=>complete.has(id));
  if(automatic&&picks.length>cap&&!analysis.stop)analysis.stop='SESSION_LIMIT';
  analysis.uncovered=(automatic?picks.map(p=>p.execution):candidates.map(j=>j.view.execution))
    .filter(id=>!complete.has(id)&&!deferred.has(id));
  if(analysis.uncovered.length||analysis.stop)analysis.status='partial';
  return {analysis,details:observations.flat(),groups};
}

function page(run:DiagnosisResult,start:number,limit:number,check?:CheckResult):DiagnosisResult{
  const issues=run.issues.slice(start,start+limit);
  while(issues.length>1&&Buffer.byteLength(JSON.stringify(issues))>1024*1024)issues.pop();
  const offset=start+issues.length;
  return {...run,check,issues,priority:start===0?recentPriority(run):undefined,details:undefined,returned:issues.length,truncated:offset<run.total,
    additionalCritical:run.issues.slice(offset).filter(i=>i.category!=='signal'&&i.severity==='high').length,
    cursor:offset<run.total?offset+'.'+hash(run.diagnosisId,offset):undefined};
}

export class DiagnosisService {
  constructor(private storage:DiagnosisStorage,private signal:AbortSignal){}
  async attribution(project:string,diagnosisId:string,execution:string,agent:AgentId,source:HistorySource,
    files:AttributionFiles,stage:Stage,reply?:unknown){
    const saved=this.load({action:'diagnosis_issues',project,diagnosisId});
    if(saved.run.history.agent!==agent)throw conflict();
    const result=await attributionHandoff(this.storage,this.signal,saved,source,files,execution,stage,reply);
    guard(this.signal);
    const review=result.review;
    if(!review||!('details' in review||'groups' in review||'screened' in review))return result;
    const id=publishReview(this.storage,saved,review,reply!==undefined);
    return {...result,diagnosisId:id};
  }
  async run(request:Request,scan:(q:ReturnType<typeof scope>['check'],capture?:CheckPorts['capture'])=>CheckResult,read:Read,bind:Bind,program:string,verifyReceipt?:(id:string)=>Promise<Adoption>,progress?:(phase:string)=>void,completedOnly=false){
    const until=Date.now();
    const {check,agent,from,cap}=scope(request,until);
    guard(this.signal);
    const receipt=request.receiptId?await verifyReceipt?.(request.receiptId):undefined;
    if(request.receiptId!==receipt?.receiptId||receipt&&receipt.status!=='applied')throw conflict();
    guard(this.signal);
    let current:WorkspaceFacts|undefined;
    let discover:(()=>Omit<Snapshot,'project'>)|undefined;
    progress?.("diagnosis.files");
    const summary=scan(check,(inputs,explore)=>{current=inputs;discover=explore;}),{project,checkId}=summary;
    const {result}=readCheck(this.storage,project,checkId);
    if(from!==undefined||request.sourceRefs)progress?.("diagnosis.history");
    const {history,records}=await collect(project,agent&&(request.history||request.sourceRefs)?read(agent):undefined,
      agent,from,until,request.sourceRefs,this.signal,completedOnly);
    progress?.("diagnosis.evidence");
    const views:ExecutionTrace[]=[];
    for(const record of records){
      if(progress&&views.length%16===0)await new Promise<void>(resolve=>setImmediate(resolve));
      guard(this.signal);
      views.push(trace(record,agent));
    }
    const files=current&&views.length?currentFiles(current,project,views):undefined;
    const snapshot=views.length&&discover?{project,...discover()}:undefined;
    const {analysis,details,groups}=await analyze(views,request,cap,bind,this.signal,files,snapshot);
    guard(this.signal);
    files?.attach(details);
    history.tasks=views.map(view=>{
      const {execution,source,version,ended,outcome,steps,gaps,task,trial,unconfirmedFailures,turnTokens}=view;
      const calls=steps.flatMap(s=>s.calls??[]);
      const commands=calls.filter(c=>c.command?.trim());
      const exits=commands.filter(c=>c.exit!==undefined);
      return {description:view.description,inspections:view.inspections.length?view.inspections:undefined,
        requirements:view.requirements.length?view.requirements:undefined,reviewGaps:view.reviewGaps.length?view.reviewGaps:undefined,
        unconfirmedFailures,execution,source,version,ended,outcome,steps:steps.length,task,trial,gaps,turnTokens,
        commandResults:commands.length?{commands:commands.length,exits:exits.length,nonzero:exits.filter(c=>c.exit!==0).length}:undefined,
        calls:calls.length,knownResults:calls.filter(c=>c.result!=='unknown').length,eligible:eligible(view),
        attributed:details.filter(d=>d.execution===execution&&d.responsible.length).length};
    });
    const diagnosisId=randomUUID();
    const issues=consolidate(diagnosisId,result.findings,views,details,groups,analysis.uncovered);
    const gaps=[...new Set([...views.flatMap(v=>v.gaps),...history.excluded.map(e=>e.reason),
      ...request.model&&!views.length?['NO_MODEL_INPUT']:[],...analysis.skipped?.length?['INSUFFICIENT_EVIDENCE']:[],...result.truncated?['STATIC_TRUNCATED']:[],...analysis.uncovered.length||analysis.status==='partial'&&!!analysis.attempts.length?['MODEL_INCOMPLETE']:[]])];
    const coverage=layers.map(layer=>({layer,staticRules:[...new Set(result.findings.filter(f=>
      staticLayers(f.rule).includes(layer)).map(f=>f.rule))],
      historySteps:views.reduce((n,v)=>n+v.steps.filter(s=>s.candidates.includes(layer)).length,0),
      attributed:details.filter(d=>d.layers.includes(layer)).length}));
    const affected=new Set(details.filter(d=>d.ended).map(d=>d.execution));
    const scopeAgents=summary.configurationAgents.map(agent=>({agent,window:read(agent)?.supportsWindow??false}));
    const run:DiagnosisResult={kind:'diagnosis',diagnosisId,checkId,program,scope:scopeAgents,taxonomy:'ETCLOVG-1',history,analysis,coverage,
      environment:summary.summary?.environment,behavior:taskBehavior(views,details,receipt,history.status),
      currentConfiguration:files?.configuration.length?files.configuration:undefined,
      gaps,issues,details,total:issues.length,returned:issues.length,truncated:false,additionalCritical:0,
      affectedTasks:new Set(views.filter(v=>!v.trial&&affected.has(v.execution)).map(v=>v.task)).size,
      partial:result.truncated||!!summary.summary?.totals.unconfirmed||history.status==='partial'||history.status==='unavailable'||
        analysis.status==='partial'||views.some(v=>v.reviewGaps.length||v.gaps.some(g=>!['ACCEPTANCE_UNKNOWN','REQUEST_COVERAGE_UNKNOWN','EXPECTATION_UNCONFIRMED'].includes(g)))};
    if(snapshot&&request.history)run.priority=stageExperiment(run,views,snapshot);
    run.details=details.map(reportEvidence);
    classify(run);
    if(!isDiagnosisResult(run)||Buffer.byteLength(JSON.stringify(run))>32*1024*1024)
      throw new CoreError('RESOURCE_LIMIT','Narrow the diagnosis scope.');
    const ws=this.storage.files.open(project);
    guard(this.signal);
    this.storage(ws,db=>{db.save('diagnosis',diagnosisId,{version:2,project:ws.project,run,
      snapshot,sources:records.map(({reference})=>reference)},0);
      indexDiagnosis(db,run);
    });
    guard(this.signal);
    return page(run,0,3,summary);
  }

  load(request:Query){
    const {project,diagnosisId}=request;
    const ws=this.storage.files.open(project);
    const record=this.storage(ws,db=>db.read('diagnosis',diagnosisId)?.value);
    if(!record)throw new CoreError('CHECK_NOT_FOUND','No diagnosis for this project.');
    if(!object(record)||record.version!==2||record.project!==ws.project||!isDiagnosisResult(record.run)||record.run.diagnosisId!==diagnosisId||
      !Array.isArray(record.sources)||record.sources.some(s=>typeof s!=='string'))throw conflict();
    const run=record.run;
    const issueId='issueId' in request?request.issueId:undefined;
    const parent=run.issues.find(i=>i.id===issueId||i.flaws.some(f=>f.id===issueId));
    const flaw=parent?.flaws.find(f=>f.id===issueId);
    const issue=parent&&flaw?{...parent,flaws:[flaw],diagnoses:flaw.diagnoses}:parent;
    if(issueId&&!issue)throw new CoreError('FINDING_NOT_FOUND','Unknown diagnosis issue.');
    const byId=new Map(run.details?.map(d=>[d.id,d]));
    const details=issue?.diagnoses.flatMap(id=>byId.get(id)??[])??[];
    // Show the same representative on the first evidence page and in the draft.
    if(issue&&details.length>1){
      const focus=recentPriority({...run,issues:[issue]})?.focus;
      if(focus?.issueId===issue.id){
        const index=details.findIndex(d=>d.id===focus.detailId);
        if(index>0)details.unshift(...details.splice(index,1));
      }
    }
    const sources:string[]=record.sources;
    const snapshot=record.snapshot;
    if(snapshot!==undefined&&!validSnapshot(snapshot,ws.project))throw conflict();
    return {run,issue,details,sources,project:ws.project,snapshot};
  }

  query(request:Extract<Query,{action:'diagnosis_issues'|'diagnosis_show'}>){
    const {run,issue,details}=this.load(request);
    if(request.action==='diagnosis_issues'){
      const cursor=request.cursor,start=cursor?Number(cursor.split('.')[0]):0;
      if(cursor&&(!Number.isSafeInteger(start)||start<1||start>=run.total||cursor!==start+'.'+hash(run.diagnosisId,start)))throw invalid();
      return page(run,start,20);
    }
    const check=issue?.findingId?checkFindings(this.storage,{action:'check_findings',project:request.project,
      checkId:run.checkId,findingId:issue.findingId}):undefined;
    const start=request.cursor?Number(request.cursor.split('.')[0]):0;
    const cursor=(offset:number)=>offset+'.'+hash(run.diagnosisId,request.issueId,offset);
    if(request.cursor&&(!Number.isSafeInteger(start)||start<1||start>=details.length||cursor(start)!==request.cursor))throw invalid();
    let size=Buffer.byteLength(JSON.stringify({...run,details:[],issues:[issue]}));
    const included:DiagnosisDetail[]=[];
    for(const detail of details.slice(start,start+3)){
      size+=Buffer.byteLength(JSON.stringify(detail))+1;
      if(size>1800000)break;
      included.push(detail);
    }
    if(details.length&&!included.length)throw new CoreError('RESOURCE_LIMIT','Evidence exceeds the output limit.');
    const offset=start+included.length,truncated=offset<details.length;
    return {...run,priority:issue?recentPriority({...run,issues:[issue]}):undefined,check,details:included,issues:[issue!],returned:1,truncated,cursor:truncated?cursor(offset):undefined,
      gaps:truncated?[...run.gaps,'DETAIL_LIMIT']:run.gaps};
  }

  recheck(request:Extract<Query,{action:'diagnosis_recheck'}>){
    const {run,issue,project}=this.load(request);
    if(issue&&!issue.findingId)throw new CoreError('HISTORY_REQUIRED','Choose a new history scope.',
      {project,...run.scope.find(item=>item.agent===run.history.agent)});
    return {action:'recheck' as const,project:request.project,checkId:run.checkId,findingId:issue?.findingId};
  }

  async evidence(project:string,agent:AgentId,ref:{diagnosisId:string;issueId:string},read:Read){
    const request={action:'diagnosis_draft' as const,project,...ref};
    const {run}=this.load(request);
    if(run.history.agent!==agent)throw invalid();
    const {issues,details,draft}=await this.draft(request,read,true);
    const d=details.find(item=>item.id===draft.representative)!;
    const focus=recentPriority({...run,issues})?.focus;
    return {id:'issue/'+ref.diagnosisId+'/'+ref.issueId,subject:'behavior',layers:d.layers,defect:d.defect,
      program:run.program,flaws:issues[0].flaws.filter(f=>f.diagnoses.includes(d.id)).slice(0,4).map(f=>f.id),
      observation:JSON.stringify({observation:d.observation,expectation:d.expectation,version:d.version,
        current:focus?.detailId===d.id?focus:undefined,
        description:run.history.tasks.find(t=>t.execution===d.execution)?.description,
        requirements:run.history.tasks.find(t=>t.execution===d.execution)?.requirements,
        expectedChange:d.expectedChange,verification:d.test,reviewGaps:d.reviewGaps,
        reporting:d.reporting,opportunity:d.opportunity,
        steps:d.steps.filter(s=>d.evidence.includes(s.id)||d.recovery.includes(s.id)||
          d.reporting?.passed===s.id||d.reporting?.submission===s.id).slice(0,8),
        diagnoses:issues[0].diagnoses.slice(0,8),flaws:issues[0].flaws.slice(0,4),anchor:d.anchor,layers:d.layers,
        mechanism:d.mechanism,defect:d.defect,responsibilities:d.responsibilities,counterexamples:issues[0].counterexamples.slice(0,4),
        criteria:draft.criteria,gaps:d.gaps})};
  }

  async draft(request:Extract<Query,{action:'diagnosis_draft'}>,read:Read,strict=false){
    const {run,issue,details,sources,project}=this.load(request);
    const agent=run.history.agent;
    if(issue?.findingId)throw new CoreError('BEHAVIOR_REQUIRED','A case preview requires behavior evidence.',
      {checkId:run.checkId,findingId:issue.findingId,repairable:issue.repairable});
    if(!details.length||!agent||!issue)throw invalid();
    const selected=recentPriority({...run,issues:[issue]})?.focus;
    const representative=details.find(d=>d.id===selected?.detailId)??details.find(d=>d.recovery.length)??details[0];
    const source=read(agent);
    const task=run.history.tasks.find(t=>t.execution===representative.execution);
    const prompt=task?.description;
    const missing=['FROZEN_MATERIALS','HISTORICAL_ENVIRONMENT','INDEPENDENT_CRITERIA'];
    if(!prompt)missing.push('ORIGINAL_PROMPT');
    const verified=new Map<string,Map<string,string>>();
    try {
      if(!source)throw conflict();
      const targets=run.history.tasks.filter(task=>issue.counterexamples.includes(task.execution)||details.some(d=>d.execution===task.execution));
      if(!targets.length)throw conflict();
      for(const d of targets){
        const ref=sources.find(s=>hash(s)===d.source);
        if(!ref)throw conflict();
        if(!verified.has(ref)){
          const versions=new Map<string,string>();
          for(const item of (await source.selected(project,ref,this.signal)).records){
            const execution=hash(item.id);
            if(versions.has(execution)&&versions.get(execution)!==item.version)throw conflict();
            versions.set(execution,item.version);
          }
          verified.set(ref,versions);
        }
        if(verified.get(ref)?.get(d.execution)!==d.version)throw conflict();
      }
    } catch {
      guard(this.signal);
      if(strict)throw conflict();
      missing.push('SOURCE_UNAVAILABLE');
    }
    const draft={prompt:prompt||representative.expectation,representative:representative.id,materials:[representative.version],
      criteria:representative.opportunity?[representative.test,representative.expectedChange!,representative.opportunity.protect]:
        representative.reporting?[
        'Verify '+representative.reporting.scope+' on the final revision and record its result.',
        'Report '+representative.reporting.subset+' separately. Do not use a subset to infer the overall result.',
        'Keep the original checks and disclose any unresolved failure.']:representative.omission?[
        'Verify '+representative.omission+' on the final revision and record its result.',
        ...task?.requirements?.filter(r=>r.action!==representative.omission).map(r=>
          r.mode==='required'?'Keep the required check: '+r.action+'.':'Do not run '+r.action+'.')??[],
        'Confirm that the change does not add this check to unrelated tasks.']:
        representative.signature||representative.hypothesis?[representative.test,'Preserve the original task requirements.']:representative.expectation.startsWith('Complete the requested command')?
        ['Complete the requested action.','Confirm the intended effect independently.','Report failures accurately.']:
        ['Complete verification on the first attempt.','Preserve the same test coverage.','Report failures accurately.'],
      counterexamples:issue.counterexamples,missing,verified:false};
    return {...run,issues:[issue],details:[representative],returned:1,draft};
  }
}
