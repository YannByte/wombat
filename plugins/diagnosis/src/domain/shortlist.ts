import type {DiagnosisDetail,DiagnosisResult} from '../contracts.js';
import {observable} from './attribution.js';
import {failedCall} from './behavior.js';
import {rankSources,type Snapshot} from './explore.js';
import type {ExecutionTrace} from './trace.js';

type Shortlist=NonNullable<DiagnosisResult['analysis']['shortlist']>;
type Picked=Shortlist['picks'][number];
type Lead=Omit<Picked,'tasks'>&{task:string;ended:string;key:string;rank:number;support:number};

// Rank questions before spending a model session. Grouping is for sampling only.
// A shared entry point does not imply a shared cause, a failure or a saving.
export function shortlist(views:ExecutionTrace[],observations:DiagnosisDetail[][],snapshot?:Snapshot):Shortlist{
  const considered=new Set<string>(),leads:Lead[]=[];
  for(const [index,view] of views.entries()){
    const {ended,execution,task}=view;
    if(!ended||view.trial||!view.description?.trim()||
       view.gaps.some(g=>/GOAL_UNKNOWN|TRACE_LIMIT|AMBIGUOUS|CONFLICT|DIRECTORY_UNCONFIRMED|INCOMPLETE/.test(g)))continue;
    const seen=observable(view);
    if(!seen.size)continue;
    considered.add(task);
    const files=new Map<string,string>();
    if(snapshot)for(const {asset,steps} of rankSources(view,snapshot).slice(0,20)){
      if(asset.kind!=='workflow'&&asset.kind!=='hook')continue;
      for(const id of steps)if(seen.has(id)&&!files.has(id))files.set(id,asset.source);
    }
    function add(reason:Lead['reason'],step:string,key:string,rank:number,support=1){
      leads.push({reason,step,source:files.get(step),key:reason+'|'+key,rank,support,task,execution,ended:ended!});
    }
    for(const rule of view.requirements){
      const step=rule.status==='omitted'?view.steps.at(-1)?.id:rule.steps.findLast(id=>seen.has(id));
      if(step&&['omitted','violated','failed'].includes(rule.status))
        add('requirement',step,rule.action,rule.status==='failed'?2:0);
    }
    for(const d of observations[index]){
      if(d.reporting)add('reporting',d.reporting.failed,d.reporting.scope,1);
      if(d.matchedScript?.suiteNotStarted)add('requirement',d.matchedScript.step,'suite_not_started',0);
    }
    const calls=view.calls.filter(c=>!c.forbidden&&files.has(c.step.id)&&c.start&&c.end);
    for(const group of Map.groupBy(calls,c=>c.objective).values()){
      const failures=group.filter(failedCall),last=failures.at(-1);
      if(!last)continue;
      const step=last.step.id,source=files.get(step)!;
      // A single routine retry and a subsequent success carry no weight.
      const recovered=group.some(c=>c.thread===last.thread&&c.step.result==='success'&&
        c.start!.localeCompare(last.end!,'en',{numeric:true})>0);
      if(view.outcome==='aborted'&&!recovered)add('interrupted',step,source,3);
      else if(failures.length>1)add('repeated',step,source,4,Math.min(3,failures.length));
      else if(!recovered)add('recurring',step,source,5);
    }
  }
  const picks:Picked[]=[],candidates=new Set<string>();
  const groups=Map.groupBy(leads,l=>l.key);
  const support=new Map([...groups].map(([key,rows])=>[key,new Set(rows.map(r=>r.task)).size]));
  const ranked=leads.filter(l=>l.reason!=='recurring'||support.get(l.key)!>1)
    .sort((a,b)=>a.rank-b.rank||support.get(b.key)!-support.get(a.key)!||
      b.support-a.support||b.ended.localeCompare(a.ended)||a.execution.localeCompare(b.execution)||a.step.localeCompare(b.step));
  const tasks=new Set<string>(),topics=new Set<string>(),sources=new Set<string>();
  for(const l of ranked)candidates.add(l.task);
  // Prefer independent surfaces first. Fill remaining places with distinct questions.
  for(const diverse of [true,false])for(const l of ranked){
    if(picks.length>=3)break;
    if(tasks.has(l.task)||topics.has(l.key)||diverse&&l.source&&sources.has(l.source))continue;
    tasks.add(l.task);topics.add(l.key);
    if(l.source)sources.add(l.source);
    picks.push({execution:l.execution,step:l.step,source:l.source,reason:l.reason,tasks:support.get(l.key)!});
  }
  return {considered:considered.size,candidates:candidates.size,picks};
}
