import type {DiagnosisBehavior,DiagnosisDetail,DiagnosisRequirement} from '../contracts.js';
import {failedCall} from './behavior.js';
import {matches,requirements} from './requirements.js';
import type {ExecutionTrace} from './trace.js';

// A follow-up can be a new request, an approval or quoted text. Count only a
// direct correction of an existing requirement with a recorded context step.
const corrective=/^(?:你(?:怎么)?(?:又|还是)?(?:(?:没有|没)(?:运行|执行|跑|做)|忘了|漏了|漏掉了|漏跑了|跳过了)|(?:you\s+)?(?:still\s+)?(?:forgot to|missed|skipped|(?:did not|didn't|failed to) (?:run|execute|perform))\s+)/iu;
export function correctionSignals(view:ExecutionTrace){
  return view.corrections.flatMap(update=>{
    const text=update.text?.trim().split(/[。！？,，;；!?]|\.\s/,1)[0];
    const event=view.evidenceEvents.find(e=>e.phase==='context'&&e.location===update.location);
    if(!event?.step||!text||!corrective.test(text)||/[“”"'「」\n]/.test(text.replace(/didn't/i,'did not')))return [];
    const step=event.step;
    return requirements(text).rules.flatMap(rule=>{
      const target=view.requirements.find(r=>r.mode==='required'&&rule.mode==='required'&&matches(rule,r.action));
      if(!target)return [];
      const later=view.calls.find(c=>c.start&&c.start.localeCompare(update.location,'en',{numeric:true})>0&&
        c.step.result!=='unknown'&&matches(target,c.step.action));
      return [{action:target.action,step:later?.step.id??step}];
    });
  });
}

type Check=DiagnosisBehavior['checks'][number];
type Outcome='passed'|'failed'|'unknown';
function outcome(v:ExecutionTrace,r:DiagnosisRequirement):Outcome{
  if(r.status==='omitted'||r.status==='violated'||r.status==='failed')return 'failed';
  if(r.status==='respected')return 'passed';
  if(r.status!=='passed')return 'unknown';
  // A green command is evidence about its input, not about later edits.
  const i=v.steps.findLastIndex(s=>r.steps.includes(s.id));
  if(i<0||v.steps.slice(i+1).some(s=>s.effects?.some(e=>e.status!=='none')))return 'unknown';
  return 'passed';
}

type TaskMap=Map<string,ExecutionTrace[]>;
function verdict(values:Outcome[]):Outcome{
  return values.includes('failed')?'failed':values.length&&values.every(s=>s==='passed')?'passed':'unknown';
}

// A single failed step may occur in several findings. Token samples may
// describe several steps, and commands from different tasks can overlap.
function observedCost(views:ExecutionTrace[]){
  const steps=new Map(views.flatMap(v=>v.calls.filter(failedCall).map(c=>[c.step.id,c.step] as const)));
  if(!steps.size)return {};
  let duration=0,until=-Infinity,tokens=0;
  const usage=new Map<string,number>();
  for(const s of [...steps.values()].sort((a,b)=>(a.started??'').localeCompare(b.started??''))){
    const start=Date.parse(s.started??''),end=start+(s.durationMs??NaN);
    duration+=Math.max(0,end-Math.max(start,until));
    until=Math.max(until,end);
    const key=s.usageRef??s.id;
    if(s.tokens===undefined||usage.has(key)&&usage.get(key)!==s.tokens)tokens=NaN;
    else if(!usage.has(key)){usage.set(key,s.tokens);tokens+=s.tokens;}
  }
  return {durationMs:Number.isSafeInteger(duration)?duration:undefined,tokens:Number.isSafeInteger(tokens)?tokens:undefined};
}

export function taskBehavior(all:ExecutionTrace[],details:DiagnosisDetail[],receipt?:Adoption,coverage?:string):DiagnosisBehavior|undefined{
  const views=all.filter(v=>v.ended&&!v.trial);
  if(!views.length&&!receipt)return;
  const tasks=Map.groupBy(views,v=>v.task);
  const checks=new Map<string,Check>();
  const summary:DiagnosisBehavior={completed:tasks.size,conclusive:0,unknown:0,checks:[],omitted:0,
    recovered:0,corrections:0,...observedCost(views)};
  const recovered=new Set(details.filter(d=>d.recovery.length&&!d.gaps.includes('UNRESOLVED_FAILURE')).map(d=>d.execution));
  for(const executions of tasks.values()){
    const correction=executions.find(v=>correctionSignals(v).length);
    const recovery=executions.find(v=>recovered.has(v.execution));
    if(correction){summary.corrections++;summary.correctionExample??=correction.execution;}
    if(recovery){summary.recovered++;summary.recoveryExample??=recovery.execution;}
    const results=executions.flatMap(v=>v.requirements.map(r=>({v,r,result:outcome(v,r)})));
    const states:Outcome[]=[];
    for(const [key,rows] of Map.groupBy(results,({r})=>r.mode+' '+r.action)){
      const {action,mode}=rows[0].r;
      let check=checks.get(key);
      if(!check){check={action,mode,passed:0,failed:0,unknown:0};checks.set(key,check);}
      const result=verdict(rows.map(row=>row.result));
      states.push(result);
      check[result]++;
      const example=rows.find(row=>row.result===result)?.v.execution;
      if(result==='failed')check.example??=example;
      if(result==='passed')check.counterexample??=example;
    }
    if(verdict(states)==='unknown')summary.unknown++;
    else summary.conclusive++;
  }
  const ranked=[...checks.values()].sort((a,b)=>b.failed-a.failed||b.unknown-a.unknown||a.action.localeCompare(b.action)||a.mode.localeCompare(b.mode));
  summary.checks=ranked.slice(0,12);
  summary.omitted=ranked.length-summary.checks.length;
  if(receipt){
    summary.followUp=followUp(tasks,receipt);
    if(summary.followUp.status==='no_tasks'&&(coverage==='unavailable'||coverage==='partial'))
      summary.followUp.status='unconfirmed';
  }
  return summary;
}

// Use only the checked public workspace receipt. Session versions and
// current file contents cannot substitute for a trace of the adopted asset.
export type Adoption={revision:string;receiptId?:string;status:string;appliedAt?:string;goal:string;
  files:{path:string;afterHash:string;written:boolean}[]};

function followUp(tasks:TaskMap,receipt:Adoption):NonNullable<DiagnosisBehavior['followUp']>{
  const {revision,appliedAt,files}=receipt;
  const since=Date.parse(appliedAt??'');
  const target=requirements(receipt.goal);
  const evidence:NonNullable<DiagnosisBehavior['followUp']>={revision,appliedAt,matched:0,recurred:0,unknown:0,
    status:Number.isFinite(since)?'no_tasks':'missing_time'};
  if(evidence.status==='missing_time')return evidence;
  if(receipt.status!=='applied'||!receipt.receiptId)return {...evidence,status:'unconfirmed'};
  const conditions=new Set<string>();
  for(const group of tasks.values()){
    const later=group.filter(v=>v.ended&&Date.parse(v.ended)>since);
    if(!later.length)continue;
    // Only count an explicit matching check. An arbitrary proposal title or
    // a later run of the same command does not define a comparable task.
    const confirmed=later.every(v=>{
      if(target.partial||!target.rules.length||v.goal!==target.identity||!v.host.conditions||v.outcome!=='completed'||
        !v.steps.some(s=>s.started&&Date.parse(s.started)>since)||
        v.steps.some(s=>s.started&&Date.parse(s.started)<=since))return false;
      const used=[...v.anchors.values()];
      return files.length>0&&files.every(f=>f.written&&
        used.some(a=>a.asset===f.path&&a.version===f.afterHash&&a.role==='used')&&
        !used.some(a=>a.asset===f.path&&a.version!==f.afterHash));
    });
    const states=later.map(v=>verdict(v.requirements.map(r=>outcome(v,r))));
    if(!confirmed||states.includes('unknown')){evidence.unknown++;continue;}
    for(const v of later)conditions.add(v.conditions);
    evidence.matched++;
    if(states.includes('failed')){
      evidence.recurred++;
      evidence.example??=later[states.indexOf('failed')].execution;
    }
  }
  if(conditions.size>1)return {revision,appliedAt,matched:0,recurred:0,
    unknown:evidence.unknown+evidence.matched,status:'unconfirmed'};
  if(evidence.matched)evidence.status='observed';
  else if(evidence.unknown)evidence.status='unconfirmed';
  return evidence;
}
