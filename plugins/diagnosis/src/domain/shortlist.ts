import type {DiagnosisDetail,DiagnosisResult} from '../contracts.js';
import {observable} from './attribution.js';
import {failedCall} from './behavior.js';
import {correctionSignals} from './task-behavior.js';
import {workflowDetour} from './priority.js';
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
    const files=new Map<string,string>(),related=new Map<string,string>();
    if(snapshot)for(const {asset,steps} of rankSources(view,snapshot).slice(0,20)){
      for(const id of steps){
        if(!seen.has(id))continue;
        if(!related.has(id))related.set(id,asset.source);
        if((asset.kind==='workflow'||asset.kind==='hook')&&!files.has(id))files.set(id,asset.source);
      }
    }
    function add(reason:Lead['reason'],step:string,key:string,rank:number,support=1,source?:string){
      leads.push({reason,step,source,key:JSON.stringify([reason,key,view.conditions]),rank,support,task,execution,ended:ended!});
    }
    for(const rule of view.requirements){
      const missing=rule.status==='omitted';
      const step=missing?view.steps.at(-1)?.id:rule.steps.findLast(id=>seen.has(id));
      // For an omission the boundary is only evidence of scope. Never link
      // the last executed command's implementation to the absent command.
      if(step&&(missing||rule.status==='violated'||rule.status==='failed')){
        const source=missing?observations[index].find(d=>d.omission===rule.action)?.leads?.find(l=>l.relation==='directive')?.source:
          related.get(step);
        add('requirement',step,rule.status+' '+rule.action,rule.status==='failed'?3:1,1,source);
      }
    }
    for(const d of observations[index]){
      if(d.reporting)add('reporting',d.reporting.failed,d.reporting.scope,2,1,related.get(d.reporting.failed));
      const script=d.matchedScript;
      if(script?.suiteNotStarted&&view.requirements.some(r=>r.mode==='required'&&r.steps.includes(script.step)))
        add('requirement',script.step,'suite_not_started',0,1,'package.json');
      const detour=workflowDetour(d,{steps:view.steps.length,gaps:view.gaps,requirements:view.requirements});
      if(detour)add('detour',detour.step,detour.lead.source+' '+detour.action,5,1,detour.lead.source);
    }
    for(const {action,step} of correctionSignals(view))
      if(seen.has(step))add('correction',step,action,4,1,related.get(step));
    const calls=view.calls.filter(c=>!c.forbidden&&files.has(c.step.id)&&c.start&&c.end);
    for(const group of Map.groupBy(calls,c=>JSON.stringify([c.objective,c.thread])).values()){
      const failures=group.filter(failedCall),last=failures.at(-1);
      if(!last)continue;
      const step=last.step.id,source=files.get(step)!;
      const observation=observations[index].find(d=>d.evidence.includes(step)&&!d.omission);
      if(!observation)continue;
      const recovery=observation.recovery.length&&!observation.gaps.includes('UNRESOLVED_FAILURE');
      if(view.outcome==='aborted'&&!recovery)add('interrupted',step,source,6,1,source);
      else if(failures.length>1){
        // Independent checks and reruns after edits do not establish repeated
        // obstruction. Count only consecutive failures against the same target.
        const previous=failures.at(-2)!;
        const between=view.calls.slice(view.calls.indexOf(previous)+1,view.calls.indexOf(last));
        if(previous.end!.localeCompare(last.start!,'en',{numeric:true})<0&&
          (!previous.step.ended||!last.step.started||previous.step.ended<=last.step.started)&&
          !previous.effects.length&&!between.some(c=>c.effects.length||c.start||c.step.action==='context'))
          add('repeated',step,source,7,Math.min(3,failures.length),source);
      }else if(!recovery)add('recurring',step,source,8,1,source);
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
