import {defaultTestEntry as testEntry} from '@wombat/workspace';
import type {DiagnosisResult,DiagnosisDetail} from '../contracts.js';
import {directRecovery,issueOrder} from './consolidate.js';
import {hash} from './trace.js';

type Priority=NonNullable<DiagnosisResult['priority']>;
type PriorityInput=Pick<DiagnosisResult,'history'|'issues'|'details'|'partial'|'analysis'|'behavior'|'priority'>;
type Focus=NonNullable<Priority['focus']>;
type Task=DiagnosisResult['history']['tasks'][number];
type Candidate={rank:number;ended:string;focus:Focus};


function opportunity(d:DiagnosisDetail,task:Task){
  const step=d.steps.find(s=>s.id===(d.opportunity?.step??d.evidence[0]));
  if(!step||d.counterevidence.length)return;
  const idea=d.opportunity;
  const checks=task.requirements??[];
  const manifest=d.leads?.find(l=>l.source==='package.json'&&l.relation==='entry');
  // A missed command or incomplete reply can still be reviewed as an outcome.
  // Neither one identifies what the maintainer should change.
  if(!d.reviewGaps?.length&&!task.reviewGaps?.length&&manifest&&d.matchedScript?.step===step.id&&d.matchedScript.suiteNotStarted&&
    checks.some(r=>r.mode==='required'&&r.steps.includes(step.id)&&['tests','npm test','npm run test'].includes(r.action))){
    return {rank:0,kind:'inactive_test' as const,step:step.id,action:step.action,
      lead:manifest,verification:d.test,expectedChange:'The test entry runs the intended suite and reports its outcome.',
      protect:'Keep the intended suite and propagate test failures.'};
  }
  // An experiment can be worth checking despite unknown historical use. It
  // must not displace a verified inactive test entry for the same observation.
  if(idea&&d.interpretation&&d.expectedChange&&d.test&&(d.confidence==='medium'||d.confidence==='high')&&
    d.evidence.includes(idea.step)&&!d.leads?.some(l=>l.relation==='coverage')){
    return {rank:d.reporting?2:4,kind:'investigate' as const,action:step.action,step:idea.step,lead:idea,
      summary:d.interpretation,alternative:idea.change,expectedChange:d.expectedChange,verification:d.test,protect:idea.protect};
  }
  if(d.reviewGaps?.length||task.reviewGaps?.length)return;
  // Only promote a reviewed explanation if the used asset still matches the
  // snapshot. A matching file name or a current mention is not a load event.
  if(d.anchor&&d.mechanism&&d.expectedChange&&d.test&&d.responsible.length&&!d.recovery.length){
    for(const s of d.steps){
      if(!d.responsible.includes(s.id))continue;
      for(const a of s.anchors??[]){
        if(a.role!=='used'||hash(a.asset,a.version,a.location)!==d.anchor)continue;
        const current=d.leads?.find(l=>d.matchedScript?.step===s.id?l.source==='package.json'&&l.relation==='entry':
          l.source===a.asset&&l.version===a.version);
        if(current)return {rank:d.severity==='high'?1:2,kind:'reviewed' as const,action:s.action,step:s.id,
          lead:current,summary:d.mechanism,expectedChange:d.expectedChange,verification:d.test,protect:'Preserve the original task requirements.'};
      }
    }
    return;
  }

  return workflowDetour(d,task);
}

export function workflowDetour(d:DiagnosisDetail,task:Pick<Task,'steps'|'gaps'|'requirements'>){
  const step=d.steps.find(s=>s.id===d.evidence[0]);
  const checks=task.requirements??[];
  const lead=d.leads?.find(l=>l.relation==='directive'&&l.line);
  const manifest=d.leads?.find(l=>l.source==='package.json'&&l.relation==='entry');
  if(!step||d.omission||d.counterevidence.length||d.reviewGaps?.length)return;
  if(step.action==='task start'&&step.signal==='Active task reported'&&lead&&
    d.steps.some(s=>d.followup?.includes(s.id)&&s.action==='task show'&&s.result==='success')){
    return {rank:3,kind:'active_task' as const,action:step.action,step:step.id,lead,verification:d.test,
      expectedChange:'Check task status before starting new work.',protect:'Preserve active work and start only once when idle.'};
  }

  // Investigate a different entrance to the same requested suite. An ordinary
  // retry, a mandated first command or an unrelated later success does not qualify.
  if(!lead||!manifest||!checks.some(r=>r.mode==='required'&&r.action==='tests'&&r.status==='passed')||
    checks.some(r=>testEntry.test(r.action)||!['passed','respected'].includes(r.status))||step.result!=='failure'||!testEntry.test(step.action)||
    d.gaps.includes('UNRESOLVED_FAILURE')||step.signal||task.gaps.includes('INTENT_PARTIAL'))return;
  const next=d.steps.find(s=>d.recovery.includes(s.id)&&s.result==='success'&&s.directory===step.directory&&
    testEntry.test(s.action)&&s.action.split(' ')[0]!==step.action.split(' ')[0]);
  const manager=d.leads?.find(l=>l.relation==='manager'&&l.version===manifest.version);
  if(!next||!manager||manager.basis!==next.action.split(' ')[0]||!directRecovery(d,step.id,next.id,task.steps))return;
  return {rank:3,kind:'detour' as const,action:step.action,step:step.id,lead,recovery:next.id,alternative:next.action,
    expectedChange:'Complete the same suite without switching package managers after failure.',
    verification:'Compare both entry points on the same revision and inspect the executed tests and exit codes.',
    protect:'Keep the same test coverage and report failures accurately.'};
}

// Classify both CLI and Native reviews before saving. Observations stay
// queryable, but nonzero exits alone do not count as diagnosed failures.
export function classify(run:PriorityInput&Pick<DiagnosisResult,'overview'>){
  if(run.history.status==='not_requested')return;
  const byId=new Map(run.details?.map(d=>[d.id,d]));
  const overview={findings:0,reviews:0,signals:0};
  for(const issue of run.issues){
    const details=issue.diagnoses.flatMap(id=>byId.get(id)??[]);
    const delivery=details.find(d=>d.reporting)?.reporting;
    const review=details.find(d=>d.interpretation);
    if(delivery){
      issue.title=review?.interpretation??'Check the reported scope of verification.';
      issue.severity=review?.severity??'unknown';
      issue.verificationAction=undefined;
      issue.category='review';
    }else if(review){
      if(details.length===1){
        issue.title=review.interpretation??issue.title;
        issue.verificationAction=undefined;
        if(issue.severity==='unknown'&&review.severity)issue.severity=review.severity;
      }
      issue.category=details.some(d=>d.opportunity||d.anchor&&d.responsible.length&&d.mechanism||d.omission)?'review':'signal';
    }else issue.category=issue.findingId?'finding':details.some(d=>d.omission||d.matchedScript?.suiteNotStarted)?'review':'signal';
    if(issue.category==='signal')overview.signals++;
    else if(issue.category==='review')overview.reviews++;
    else overview.findings++;
  }
  run.overview=overview;
  const order={finding:0,review:1,signal:2};
  run.issues.sort((a,b)=>order[a.category!]-order[b.category!]||issueOrder(a,b));
  const focus=recentPriority(run)?.focus;
  if(focus){
    const index=run.issues.findIndex(i=>i.id===focus.issueId);
    if(index>=0&&run.issues[index].category==='signal'){
      run.issues[index].category='review';
      overview.signals--;overview.reviews++;
    }
    if(index>0)run.issues.unshift(...run.issues.splice(index,1));
  }
}

// Work from the full snapshot before pagination. Never reread history on a
// saved query, and recompute from the new evidence after a Native review.
export function recentPriority(run:PriorityInput):Priority|undefined{
  const {history}=run;
  if(history.status==='not_requested')return;
  if(!history.completed)return {status:history.excluded.some(e=>e.reason==='GOAL_UNKNOWN')?'insufficient':'no_history'};
  const tasks=new Map(history.tasks.map(t=>[t.execution,t]));
  const details=new Map(run.details?.map(d=>[d.id,d]));
  const uncovered=new Set(run.analysis.uncovered);
  const choices:Candidate[]=[];
  function assess(d:DiagnosisDetail){
    const task=tasks.get(d.execution);
    // An interrupted run can expose a recovery or verification opportunity.
    // It cannot establish a completed task, a missing action or a historical cause.
    const interrupted=task?.outcome==='aborted'&&d.opportunity&&!d.responsible.length&&!d.omission;
    if(!d.ended||!task?.description?.trim()||task.trial||task.outcome!=='completed'&&!interrupted||uncovered.has(d.execution)||
      task.gaps.some(g=>/GOAL_UNKNOWN|TRACE_LIMIT|AMBIGUOUS|CONFLICT|INCOMPLETE|DIRECTORY_UNCONFIRMED/.test(g)))return;
    const choice=opportunity(d,task);
    if(choice)return {choice,task:task.task??task.execution};
  }
  for(const issue of run.issues){
    if(!issue.affected)continue;
    const group=issue.diagnoses.flatMap(id=>details.get(id)??[]);
    const ordered=group.filter(d=>d.ended&&!tasks.get(d.execution)?.trial)
      .sort((a,b)=>b.ended!.localeCompare(a.ended!)||a.id.localeCompare(b.id));
    const d=ordered.find(d=>d.matchedScript?.suiteNotStarted&&assess(d))??
      ordered.find(d=>d.opportunity&&assess(d))??ordered.find(assess);
    if(!d?.ended)continue;
    const choice=assess(d)?.choice;
    if(!choice)continue;
    // A shared failure signature does not imply the same recovery or cause.
    // Count only independently supported examples of the selected behavior.
    const supported=new Set<string>();
    const retries=new Map<string,string>();
    for(const other of group){
      const task=tasks.get(other.execution);
      // All recovery steps are retained even when the rest of a long trace is compacted.
      if(choice.kind==='detour'&&task?.outcome==='completed'&&!task.trial&&
        !other.gaps.includes('UNRESOLVED_FAILURE')&&other.recovery.length&&other.recovery.every(id=>
          other.steps.some(s=>s.id===id&&s.action===choice.action&&s.result==='success'))){
        retries.set(task.task??task.execution,other.execution);
      }
      const peer=assess(other);
      if(!peer||peer.choice.kind!==choice.kind||peer.choice.action!==choice.action)continue;
      if(peer.choice.lead.source!==choice.lead.source||peer.choice.lead.version!==choice.lead.version||
        peer.choice.lead.line!==choice.lead.line)continue;
      if(choice.kind==='investigate'&&peer.choice.alternative!==choice.alternative)continue;
      if(choice.kind==='detour'&&peer.choice.alternative!==choice.alternative)continue;
      if(choice.kind==='reviewed'&&(other.anchor!==d.anchor||other.mechanism!==d.mechanism))continue;
      supported.add(peer.task);
    }
    const affected=supported.size;
    for(const task of supported)retries.delete(task);
    const uncertain=issue.affected-affected-retries.size;
    if(uncertain<0||issue.comparable!==undefined&&issue.comparable<issue.affected)continue;
    if(choice.kind==='active_task'||choice.kind==='detour'){
      if(affected<2)continue;
    }else if(issue.severity==='unknown'&&choice.kind!=='reviewed')continue;
    const {rank,lead,...evidence}=choice;
    const counter=[...issue.counterexamples,...retries.values()].flatMap(id=>tasks.get(id)??[])
      .sort((a,b)=>(b.ended??'').localeCompare(a.ended??'')||a.execution.localeCompare(b.execution))[0];
    // A later success warrants a recheck, not a claim that the fault persists.
    if(counter?.ended&&counter.ended>d.ended)continue;
    const verifyFirst=choice.kind==='investigate'||choice.kind==='detour'||choice.kind==='active_task'||
      history.status!=='observed'||run.analysis.status==='partial';
    choices.push({rank,ended:d.ended,focus:{...evidence,issueId:issue.id,detailId:d.id,execution:d.execution,
      affected,comparable:issue.comparable===undefined?undefined:issue.comparable-uncertain,
      inconclusive:issue.inconclusive+uncertain,counterexample:counter?.execution,
      source:lead.source,line:lead.line,version:lead.version,quote:lead.quote,verifyFirst}});
  }
  const best=choices.sort((a,b)=>a.rank-b.rank||Number(a.focus.verifyFirst)-Number(b.focus.verifyFirst)||
    b.focus.affected-a.focus.affected||b.ended.localeCompare(a.ended)||a.focus.issueId.localeCompare(b.focus.issueId))[0];
  if(best)return {status:'selected',focus:best.focus};
  // A concrete experiment may still have contradictory evidence. Surface the
  // need for review without promoting a disputed interpretation to a recommendation.
  const experiments=run.details?.filter(d=>d.opportunity).length;
  // Preserve a frozen experiment across interrupted or unrelated reviews.
  // A competing interpretation of the same step, or an inspection of that
  // implementation without a supported proposal, calls for manual resolution.
  const local=run.priority?.focus;
  if(local?.stageOrder&&local.kind==='investigate'&&local.verifyFirst&&local.followup){
    const issue=run.issues.find(i=>i.id===local.issueId&&i.diagnoses.includes(local.detailId));
    const d=details.get(local.detailId);
    const cited=new Set([local.step,local.followup]);
    const disputed=run.details?.some(row=>row.counterevidence.some(id=>cited.has(id))||
      (issue?.diagnoses.includes(row.id)||row.evidence.some(id=>cited.has(id)))&&
        (row.counterevidence.length||row.recovery.length||row.responsible.length||row.opportunity));
    const inspected=tasks.get(local.execution)?.inspections?.some(i=>i.source===local.source&&i.version===local.version);
    if(issue&&!issue.recovered&&!issue.counterexamples.length&&!issue.flaws.length&&!disputed&&!inspected&&
      d?.execution===local.execution&&d.evidence.includes(local.step)&&d.followup?.includes(local.followup)&&
      d.steps.some(s=>s.id===local.followup&&s.result==='success'))return run.priority;
  }
  if(experiments)return {status:'insufficient',experiments};
  const pending=run.analysis.shortlist?.picks.some(p=>!run.analysis.reviewed?.includes(p.execution));
  // A later edit can leave the final revision unverified despite a successful command.
  const follow=run.behavior?.followUp;
  const incomplete=run.partial||pending||!!run.behavior?.unknown||history.status!=='observed'||
    follow&&(follow.status!=='observed'||follow.unknown>0||follow.recurred>0)||run.issues.some(i=>i.diagnoses.length)||
    history.tasks.some(t=>!t.trial&&(!t.eligible||t.outcome!=='completed'||t.unconfirmedFailures||
      !t.requirements?.length||t.requirements.some(r=>r.status!=='passed'&&r.status!=='respected')));
  return {status:incomplete?'insufficient':'none'};
}
