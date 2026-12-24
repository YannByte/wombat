import type {DiagnosisIssue,DiagnosisDetail,Finding} from '../contracts.js';
import {hash,type ExecutionTrace} from './trace.js';
import {retryCount} from './behavior.js';
import type {Grouping} from './attribution.js';
import {actionable} from '../services/records.js';

const base=()=>({diagnoses:[],flaws:[],affected:0,recovered:0,unresolved:0,retries:0,inconclusive:0,counterexamples:[],gaps:[]});
export function consolidate(id:string,findings:Finding[],views:ExecutionTrace[],details:DiagnosisDetail[],accepted:Grouping[]=[],uncovered:string[]=[]){
  const issues:DiagnosisIssue[]=findings.filter(actionable).map(f=>({
    ...base(),id:f.id,fact:f.fact,title:f.message.slice(0,400),severity:f.status==='unconfirmed'?'unknown':f.severity==='error'?'high':'medium',
    location:f.evidence[0]?{source:f.evidence[0].source,line:f.evidence[0].line}:undefined,
    findingId:f.id,rule:f.rule,repairable:f.repairable,basis:f.rule+'@'+f.revision,
    next:f.repairable?['diagnosis_show','improvement_start']:['diagnosis_show'],
  }));
  const byExecution=new Map(views.map(view=>[view.execution,view]));
  const groups=new Map<string,DiagnosisDetail[]>();
  for(const item of details){
    const view=byExecution.get(item.execution)!;
    const step=item.steps.find(s=>s.id===item.evidence[0]);
    const key=item.reporting?item.id:item.omission?hash('omitted',view.goal,view.conditions,view.trial,item.omission):item.hypothesis?item.id:item.signature?hash('symptom',view.conditions,view.trial,step?.directory,item.signature):
      hash(view.goal,view.conditions,view.trial,step?.command??step?.action,step?.directory,item.expectation,step?.result,
        step?.action.startsWith('task ')?view.calls.find(c=>c.step.id===step.id)?.objective:undefined);
    const group=groups.get(key)??[];
    group.push(item);groups.set(key,group);
  }
  for(const [key,group] of groups){
    group.sort((a,b)=>a.id.localeCompare(b.id));
    const first=group[0],view=byExecution.get(first.execution)!;
    if(first.hypothesis){
      const flaws:DiagnosisIssue['flaws']=[];
      for(const g of accepted){
        if(!g.ids.includes(first.id))continue;
        const members=details.filter(d=>g.ids.includes(d.id)).map(d=>byExecution.get(d.execution)!);
        const tasks=new Set(members.map(v=>v.task));
        if(tasks.size>=2&&members.every(v=>!v.trial&&v.ended&&v.conditions===view.conditions&&!uncovered.includes(v.execution)))
          addFlaw(flaws,id,g,tasks.size);
      }
      issues.push({...base(),id:key,title:first.interpretation??first.observation,basis:'Model interpretation of cited steps',
        severity:first.severity??'unknown',affected:view.ended&&!view.trial?1:0,diagnoses:[first.id],flaws,gaps:first.gaps,next:['diagnosis_show','diagnosis_draft']});
      continue;
    }
    const affected=new Set(group.flatMap(d=>{
      const source=byExecution.get(d.execution)!;
      return d.ended&&!source.trial?[source.task]:[];
    }));
    const unresolved=new Set(group.flatMap(d=>{
      const v=byExecution.get(d.execution)!;
      return !v.trial&&d.ended&&(!d.recovery.length||d.gaps.includes('UNRESOLVED_FAILURE'))?[v.task]:[];
    }));
    if(first.omission){
      const peers=views.filter(v=>v.ended&&!v.trial&&v.goal===view.goal&&v.conditions===view.conditions&&!affected.has(v.task));
      const good=new Map<string,string>();
      const disputed=new Set<string>();
      for(const v of peers){
        const check=v.requirements.find(r=>r.mode==='required'&&r.action===first.omission);
        if(!v.complete||uncovered.includes(v.execution)||check?.status!=='passed')disputed.add(v.task);
        else good.set(v.task,v.execution);
      }
      for(const id of disputed)good.delete(id);
      issues.push({...base(),id:key,title:first.observation,basis:'Required invocation absent from complete command coverage.',
        severity:'high',affected:affected.size,diagnoses:group.map(d=>d.id),unresolved:affected.size,
        comparable:view.trial?undefined:affected.size+good.size,inconclusive:disputed.size,
        counterexamples:[...good.values()].sort(),gaps:[...new Set(group.flatMap(d=>d.gaps))],next:['diagnosis_show','diagnosis_draft']});
      continue;
    }
    const original=first.steps.find(s=>s.id===first.evidence[0]);
    const target=view.calls.find(c=>c.step.id===original?.id)?.objective;
    const comparable=!!target&&group.every(d=>{
      const v=byExecution.get(d.execution)!;
      return v.goal===view.goal&&v.calls.find(c=>c.step.id===d.evidence[0])?.objective===target;
    });
    const peers=new Map<string,ExecutionTrace[]>();
    for(const v of views){
      if(!comparable||view.trial||v.goal!==view.goal||v.conditions!==view.conditions||!v.ended||v.trial||affected.has(v.task))continue;
      const list=peers.get(v.task)??[];
      list.push(v);peers.set(v.task,list);
    }
    const counterexamples=[...peers.values()].filter(list=>list.every(v=>
      !uncovered.includes(v.execution)&&!v.gaps.includes('INCOMPLETE_TRACE')&&!v.gaps.includes('REQUIREMENT_UNOBSERVED')&&
      !v.requirements.some(r=>r.status==='violated'||r.status==='omitted')&&!v.gaps.some(g=>/LIMIT|AMBIGUOUS|RESULT_UNKNOWN|CONFLICT|ORPHAN|DIRECTORY_UNCONFIRMED/.test(g))&&
      v.calls.some(c=>c.step.result==='success'&&c.objective===target&&c.step.action===original?.action)&&
      !v.calls.some(c=>c.objective===target&&c.step.result!=='success'))).map(list=>list.map(v=>v.execution).sort()[0]).sort();
    const diagnoses=group.map(d=>d.id);
    const flaws:DiagnosisIssue['flaws']=[];
    for(const {ids,layer,evidence,mechanism,anchor} of accepted){
      if(!ids.some(id=>diagnoses.includes(id)))continue;
      const members=details.filter(d=>ids.includes(d.id));
      if(members.some(d=>{const v=byExecution.get(d.execution)!;return v.trial||v.conditions!==view.conditions||uncovered.includes(v.execution);}))continue;
      const tasks=new Set(members.map(d=>byExecution.get(d.execution)!).filter(v=>!v.trial).map(v=>v.task)).size;
      if(tasks<2)continue;
      addFlaw(flaws,id,{ids,layer,evidence,mechanism,anchor},tasks);
    }
    const failed=[...new Map(group.flatMap(d=>d.steps.filter(s=>d.evidence.includes(s.id))).map(s=>[s.id,s])).values()];
    function duration(){
      if(failed.some(s=>s.durationMs===undefined))return;
      // Independent tasks can overlap. Count each known time interval once
      // across the issue. Durations without timestamps remain observed work.
      let total=0,until=Number.NEGATIVE_INFINITY;
      for(const s of failed.sort((a,b)=>(a.started??'').localeCompare(b.started??''))){
        if(!s.started){total+=s.durationMs!;continue;}
        const start=Date.parse(s.started),end=start+s.durationMs!;
        total+=Math.max(0,end-Math.max(start,until));
        until=Math.max(end,until);
      }
      return total;
    }
    const usage=new Map<string,number>();
    const known=failed.every(s=>{
      const key=s.usageRef??s.id;
      if(s.tokens===undefined||usage.has(key)&&usage.get(key)!==s.tokens)return false;
      usage.set(key,s.tokens);return true;
    });
    const tokens=known?[...usage.values()].reduce((a,b)=>a+b,0):undefined;
    const problem=view.calls.find(c=>c.step.id===original?.id)?.diagnostic;
    const signal=problem?.packageName?problem.summary+' '+problem.packageName:original?.signal;
    const goalLinked=group.some(d=>byExecution.get(d.execution)!.calls.some(c=>
      d.evidence.includes(c.step.id)&&(c.explicit||c.requestedTest||c.verification||c.step.verdict==='fail')));
    const title=group.length===1?first.observation:(original?.action??'Operation')+' failed'+
      (signal&&failed.every(s=>s.signal===original?.signal)?' ('+signal+')':'')+'.';
    issues.push({id:key,title,verificationAction:original?.signal||original?.action==='command'||original?.action.startsWith('task ')?undefined:original?.action,recovered:affected.size-unresolved.size,unresolved:unresolved.size,severity:!goalLinked?'unknown':group.every(d=>d.recovery.length&&!d.gaps.includes('UNRESOLVED_FAILURE'))?'medium':'high',
      basis:first.signature?'Repeated symptoms do not establish a shared cause.':'Observed operation results',affected:affected.size,comparable:comparable?affected.size+counterexamples.length||undefined:undefined,
      inconclusive:peers.size-counterexamples.length,counterexamples,diagnoses,flaws,
      retries:group.reduce((n,d)=>n+retryCount(byExecution.get(d.execution)!,d),0),durationMs:duration(),tokens,
      gaps:[...new Set(group.flatMap(d=>d.gaps))],next:['diagnosis_show','diagnosis_draft']});
  }
  return issues.sort(issueOrder);
}

const severity={high:3,medium:2,low:1,unknown:0};
export function issueOrder(a:DiagnosisIssue,b:DiagnosisIssue){
  return severity[b.severity]-severity[a.severity]||b.affected-a.affected||a.id.localeCompare(b.id);
}

export function addFlaw(flaws:DiagnosisIssue['flaws'],id:string,{ids,layer,evidence,mechanism,anchor}:Grouping,tasks:number){
  const flawId=hash(id,mechanism,anchor,[...ids].sort());
  const existing=flaws.find(f=>f.id===flawId);
  if(existing){
    if(!existing.layers.includes(layer))existing.layers.push(layer);
    existing.evidence=[...new Set([...existing.evidence,...evidence])];
  } else flaws.push({id:flawId,mechanism,diagnoses:ids,layers:[layer],tasks,evidence});
}

// Full trajectories remain available by replaying the frozen source reference.
// A report can contain hundreds of findings from the same long execution.
// Keep every referenced step and the links between them without serializing the
// entire trajectory once per finding.
export function reportEvidence(d:DiagnosisDetail):DiagnosisDetail {
  const cited=new Set([...d.evidence,...d.recovery,...d.followup??[],...d.candidates,...d.reviewCandidates??[],
    ...d.responsible,...d.counterevidence,...d.responsibilities?.flatMap(r=>r.steps)??[]]);
  const steps=d.steps.length>12?d.steps.filter(s=>cited.has(s.id)):d.steps;
  const links=steps===d.steps?d.links:d.links.filter(l=>cited.has(l.from)&&cited.has(l.to));
  let truncated=false;
  function command(value?:string){
    if(!value||value.length<=4096)return value;
    truncated=true;
    return value.slice(0,2048)+'\n[…]\n'+value.slice(-2048);
  }
  const visible=steps.map(s=>({...s,command:command(s.command),calls:s.calls?.map(c=>({...c,command:command(c.command)}))}));
  return {...d,steps:visible,links,gaps:truncated?[...new Set([...d.gaps,'COMMAND_EXCERPT'])]:d.gaps};
}
