import {shellInvocations} from '@wombat/workspace';
import type {DiagnosisResult} from '../contracts.js';
import {failedCall,later,observedCost} from './behavior.js';
import type {Snapshot} from './explore.js';
import {planLocation} from './runner.js';
import {eligibleHistory,environment} from './shortlist.js';
import {hash,type ExecutionTrace} from './trace.js';

type Call=ExecutionTrace['calls'][number];

// Only compare literal scopes of the same runner. A narrower follow-up
// documents a different verification boundary, never a full recovery.
function scoped(call:Call,manager:string,scope:string){
  if(!call.step.command)return;
  const matches=shellInvocations(call.step.command.trim())?.commands.filter(c=>
    c.script?.manager===manager&&!c.background&&!c.uncertain&&
    c.args.at(-2)==='--scope'&&c.args.at(-1)===scope&&c.args.indexOf('--scope')===c.args.length-2);
  if(matches?.length===1)return matches[0].script?.name;
}

// Require an independent single-stage scope beside the ordered plan. Do
// not infer that the stage is independent of earlier build products.
function scopes(plan:NonNullable<ReturnType<typeof planLocation>>,text:string,stage:string){
  const rows=text.split(/\r?\n/);
  const scope=/^([\w-]+):/.exec(plan.quote)?.[1];
  if(!scope||!plan.last||plan.quote.length>180)return;
  const siblings:string[]=[];
  for(const direction of [-1,1]){
    for(let i=plan.line-1+direction;i>=0&&i<rows.length;i+=direction){
      const row=/^\s*([\w-]+):\s*\[([^\]]{1,512})\],?\s*$/.exec(rows[i]);
      if(!row)break;
      if(/^\s*(['"])([\w:.-]+)\1\s*$/.exec(row[2])?.[2]===stage)siblings.push(row[1]);
    }
  }
  if(siblings.length===1&&siblings[0]!==scope)return {scope,standalone:siblings[0]};
}

type Picked=NonNullable<DiagnosisResult['analysis']['shortlist']>['picks'][number];

// The comparison crosses execution boundaries only as counts. Never put peer
// commands, versions, step IDs or an inferred cause into an individual inquiry.
function measure(pick:Picked,views:ExecutionTrace[],snapshot:Snapshot){
  if(!pick.source||pick.reason!=='recurring')return;
  const view=views.find(v=>v.execution===pick.execution);
  const call=view?.calls.find(c=>c.step.id===pick.step);
  const stop=call?.progress;
  if(!view||!call?.corroborated||!stop)return;
  const plan=planLocation(stop,snapshot.sources);
  const file=snapshot.sources.find(f=>f.source===pick.source);
  if(!plan||!file||plan.source!==file.source||file.version!==plan.version)return;
  const pair=scopes(plan,file.text,stop.stopped);
  if(!pair)return;
  const entry=scoped(call,stop.manager,pair.scope);
  if(!entry)return;
  const narrowerAfter=(v:ExecutionTrace,prior:Call)=>{
    return v.calls.find(c=>later(prior,c)&&c.step.directory===snapshot.project&&
      c.step.result==='success'&&!failedCall(c)&&c.invocation&&!c.invocation.relocated&&
      scoped(c,stop.manager,pair.standalone)===entry);
  };
  const observed=new Set<string>(),linked=new Map<string,string>(),narrower=new Set<string>(),steps=[];
  const signature=hash(stop);
  // Count the same ordered symptom across copies separately from comparable
  // local calls. Neither the shortlist count nor elapsed time proves a cause.
  for(const v of views){
    if(v.outcome!=='completed'||!eligibleHistory(v))continue;
    for(const c of v.calls){
      if(!c.progress||!c.corroborated||c.forbidden||c.scriptError||hash(c.progress)!==signature||
        environment.has(c.diagnostic?.summary??'')||scoped(c,stop.manager,pair.scope)!==entry)continue;
      observed.add(v.task);
      steps.push(c.step);
      if(v.conditions===view.conditions&&c.step.directory===snapshot.project&&
        c.invocation&&!c.invocation.relocated&&!c.invocation.unlinked&&c.invocation.scripts.length===1){
        linked.set(c.step.id,v.task);
        if(narrowerAfter(v,c))narrower.add(v.task);
      }
    }
  }
  const {durationMs}=observedCost(steps);
  if(!durationMs||linked.get(call.step.id)!==view.task)return;
  const follow=narrowerAfter(view,call);
  const order={...pair,observed:observed.size,completed:stop.completed,durationMs,
    outerSuccess:steps.filter(s=>s.result==='success').length};
  return {view,call,stop,plan,linked,follow,order,narrower};
}

export function stageFacts(pick:Picked,views:ExecutionTrace[],snapshot:Snapshot){
  const match=measure(pick,views,snapshot);
  if(!match)return;
  const {linked,plan,order,follow}=match;
  return {historicalTasks:order.observed,matchingRootTasks:new Set(linked.values()).size,
    rootTasksWithLaterNarrowerWrapperSuccess:match.narrower.size,
    wholeCommandMs:order.durationMs,outerSuccesses:order.outerSuccess,scope:order.scope,
    currentLine:plan.line,currentVersion:plan.version,
    narrowerWrapperSuccess:follow&&{scope:order.standalone,step:follow.step.id}};
}

export function stageExperiment(run:DiagnosisResult,views:ExecutionTrace[],snapshot:Snapshot):DiagnosisResult['priority']{
  const {analysis,issues,details}=run;
  const pick=analysis.shortlist?.picks[0];
  if(!details||!pick?.order||issues.some(i=>i.findingId||i.flaws.length))return;
  const match=measure(pick,views,snapshot);
  if(!match)return;
  const {view,call,stop,plan,follow,order}=match;
  const detail=details.find(d=>d.execution===pick.execution&&d.evidence.includes(pick.step)&&!d.hypothesis);
  const issue=issues.find(i=>detail&&i.diagnoses.includes(detail.id));
  if(!detail||!issue||issue.counterexamples.length||issue.recovered||issue.affected<2)return;
  const members=new Set(issue.diagnoses);
  const cited=new Set(details.filter(d=>members.has(d.id)&&!d.recovery.length&&!d.counterevidence.length&&
    !d.reporting&&!d.omission).flatMap(d=>d.evidence));
  const linked=new Set([...match.linked].flatMap(([id,task])=>cited.has(id)?[task]:[]));
  if(!linked.has(view.task)||linked.size!==issue.affected||linked.size!==pick.tasks)return;
  if(!follow||!detail.steps.some(s=>s.id===pick.step))return;
  // Keep the cited narrower result available after trace compaction.
  detail.followup=[...new Set([follow.step.id,...detail.followup??[]])].slice(0,512);
  const {source,version,line,quote}=plan;
  return {status:'selected',focus:{kind:'investigate',verifyFirst:true,issueId:issue.id,detailId:detail.id,
    execution:view.execution,step:call.step.id,followup:follow.step.id,action:stop.stopped,source,version,line,quote,
    affected:linked.size,inconclusive:issue.inconclusive,
    stageOrder:order,
    summary:order.observed+' tasks reported a stop at '+stop.stopped+'. '+linked.size+
      ' root tasks match the current order. Whole-command duration '+order.durationMs+' ms. Savings unmeasured.',
    alternative:'Test running '+stop.stopped+' earlier in '+order.scope+'.',
    expectedChange:'Reach the first actionable error sooner without losing coverage.',
    verification:'Compare time to first actionable error on the same failing revision and run a passing control without prior outputs.',
    protect:'Retain every check, prerequisite and failure exit. A narrower success does not verify the full workflow.'}};
}
