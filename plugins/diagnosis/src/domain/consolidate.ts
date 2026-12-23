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
    const key=item.hypothesis?item.id:item.signature?hash('symptom',view.conditions,view.trial,step?.directory,item.signature):
      hash(view.goal,view.conditions,view.trial,step?.action,step?.directory,item.expectation,step?.result,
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
        severity:'unknown',affected:view.ended&&!view.trial?1:0,diagnoses:[first.id],flaws,gaps:first.gaps,next:['diagnosis_show','diagnosis_draft']});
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
      !uncovered.includes(v.execution)&&!v.gaps.some(g=>/LIMIT|AMBIGUOUS|RESULT_UNKNOWN|CONFLICT|ORPHAN|DIRECTORY_UNCONFIRMED/.test(g))&&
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
      let total=0;
      for(const d of group){
        let until=0;
        const steps=failed.filter(s=>d.evidence.includes(s.id)).sort((a,b)=>(a.started??'').localeCompare(b.started??''));
        for(const s of steps){
          if(!s.started){total+=s.durationMs!;continue;}
          const start=Date.parse(s.started),end=start+s.durationMs!;
          total+=Math.max(0,end-Math.max(start,until));
          until=Math.max(end,until);
        }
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
    const title=group.length===1?first.observation:(original?.action??'Operation')+' failed'+
      (signal?' ('+signal+')':'')+'.';
    issues.push({id:key,title,verificationAction:original?.signal||original?.action.startsWith('command/')||original?.action.startsWith('task ')?undefined:original?.action,recovered:affected.size-unresolved.size,unresolved:unresolved.size,severity:group.every(d=>d.recovery.length&&!d.gaps.includes('UNRESOLVED_FAILURE'))?'medium':'high',
      basis:first.signature?'Repeated symptoms do not establish a shared cause.':'Observed operation results',affected:affected.size,comparable:comparable?affected.size+counterexamples.length||undefined:undefined,
      inconclusive:peers.size-counterexamples.length,counterexamples,diagnoses,flaws,
      retries:group.reduce((n,d)=>n+retryCount(byExecution.get(d.execution)!,d),0),durationMs:duration(),tokens,
      gaps:[...new Set(group.flatMap(d=>d.gaps))],next:['diagnosis_show','diagnosis_draft']});
  }
  const severity={high:3,medium:2,low:1,unknown:0};
  return issues.sort((a,b)=>severity[b.severity]-severity[a.severity]||b.affected-a.affected||a.id.localeCompare(b.id));
}

export function addFlaw(flaws:DiagnosisIssue['flaws'],id:string,{ids,layer,evidence,mechanism,anchor}:Grouping,tasks:number){
  const flawId=hash(id,mechanism,anchor,[...ids].sort());
  const existing=flaws.find(f=>f.id===flawId);
  if(existing){
    if(!existing.layers.includes(layer))existing.layers.push(layer);
    existing.evidence=[...new Set([...existing.evidence,...evidence])];
  } else flaws.push({id:flawId,mechanism,diagnoses:ids,layers:[layer],tasks,evidence});
}
