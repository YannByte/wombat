import {commandEdit} from './review-edits.js';
import {digest} from '@wombat/runtime';
import type {EvaluationComparison,EvaluationResult,SuiteResult} from './contracts.js';
import {sameAssessment} from './services/assessment.js';
import {outcomes} from './outcomes.js';

type Ref=EvaluationComparison['baseline'];
type Result=SuiteResult|EvaluationResult;
type Load=(ref:Ref)=>Promise<EvaluationResult|undefined>;
type Count={baseline:number;candidate:number;paired:number;unknown:number};
const zero=():Count=>({baseline:0,candidate:0,paired:0,unknown:0});

function proof(source:EvaluationResult|undefined,ref:Ref,key:string) {
  const run=source?.run;
  if(!run||run.runId!==ref.runId||source?.plan.evaluationId!==ref.evaluationId||
    ![run.baseline,run.candidate].some(r=>sameAssessment(r,ref)))return;
  const trial=run.trials.find(t=>t.trialId===ref.trialId&&t.status==='completed');
  const score=trial?.criteria.find(c=>c.criterionId===key);
  const rule=source.plan.criteria.find(c=>c.id===key);
  if(!score||!trial||!rule)return;
  const complete=trial.trace?.complete===true;
  const missing=rule.kind==='command'&&score.evidence==='complete_trace'&&score.status==='fail';
  if(missing&&(!complete||trial.trace?.events.some(e=>
    e.kind==='command'&&e.commandSha256===digest(rule.command))))return;
  // Only display parameter-free checks. A trace may contain private arguments.
  const command=rule.kind==='command'&&/^(?:npm|pnpm|yarn|bun)(?: run)? (?:typecheck|test|lint|build)$/.test(rule.command)
    ?rule.command:undefined;
  return {status:score.status,basis:score.evidence,complete,command,omitted:missing,
    trace:trial.trace?.detailSha256,items:score.itemIds,
    commands:trial.trace?.events.filter(e=>e.kind==='command'&&e.phase==='finished'&&
      (missing||score.itemIds?.includes(e.itemId))).map(({itemId,commandSha256,exitCode})=>({itemId,commandSha256,exitCode}))};
}

export {commandEdit} from './review-edits.js';
export async function reviewComparison(result:Result,load?:Load,diff?:string,includeText=true){
  const links=new Map<string,ReturnType<typeof commandEdit>>();
  function link(command?:string){
    if(!command||!diff)return;
    if(!links.has(command))links.set(command,commandEdit(diff,command,includeText));
    return links.get(command);
  }
  const stats=outcomes(result);
  const rows=result.kind==='suite'?result.rows.map(r=>({caseId:r.caseId,title:r.title,revision:r.revision,round:r.repetition,
    comparisons:r.status==='completed'&&!r.pair?.incomparable?r.comparisons:undefined})):
    [{caseId:result.plan.fixture?.caseId,title:undefined,revision:result.plan.fixture?.revision,round:1,comparisons:result.run?.comparisons}];
  type Group=Count&{caseId?:string;title?:string;revision?:string;criterion:string;regressions:number[];omissions:number[]};
  const groups=new Map<string,Group>();
  const total=zero();
  const rounds=[];
  let incomplete=false;
  for(const {caseId,title,revision,round,comparisons} of rows){
    for(const comparison of comparisons??[]){
      if(comparison.mandatory===false)continue;
      const {criterionId:criterion,outcome,baseline,candidate}=comparison;
      const key=JSON.stringify([caseId,revision,criterion]);
      const group:Group=groups.get(key)??{...zero(),caseId,title,revision,criterion,regressions:[],omissions:[]};
      groups.set(key,group);
      if(outcome==='regressed')group.regressions.push(round);
      for(const count of [total,group]){
        if(outcome==='unconfirmed'){count.unknown++;continue;}
        count.paired++;
        if(['baseline_passed','preserved','regressed'].includes(outcome))count.baseline++;
        if(!['regressed','criterion_failed'].includes(outcome))count.candidate++;
      }
      if(load){
        const before=proof(await load(baseline),baseline,criterion);
        const after=proof(await load(candidate),candidate,criterion);
        if(outcome==='regressed'&&after?.omitted&&after.complete)group.omissions.push(round);
        if(!before||!after)incomplete=true;
        rounds.push({caseId,revision,criterion,round,outcome,baseline,candidate,before,after,change:link(after?.command)});
      }
    }
  }
  const criteria=[...groups.values()].sort((a,b)=>b.regressions.length-a.regressions.length);
  const regression=(stats.criticalRegressions??0)>0;
  const unpaired=result.kind==='suite'?result.rows.filter(row=>
    row.status!=='completed'||row.pair?.incomparable||(row.caseType==='skill_trigger'
      ? !row.pair||row.pair.before===undefined||row.pair.after===undefined
      : !row.comparisons?.length)).length:Number(!result.run?.comparisons.length);
  const probes=result.kind==='suite'?result.rows.flatMap(row=>row.caseType==='skill_trigger'?[{
    caseId:row.caseId,title:row.title,revision:row.revision,round:row.repetition,status:row.status,stats:row.stats,
    pair:row.pair,evaluations:row.skillEvaluationIds,quality:'unassessed' as const}]:[]):[];
  const gain=total.candidate>total.baseline;
  const gaps=stats.execution!=='completed'||!stats.complete||unpaired||incomplete||total.unknown;
  const recommendation=regression?'keep_original':
    gaps||!total.paired?'need_evidence':
    stats.verdict==='passed'&&gain?'adopt':'keep_original';
  return {recommendation,total,criteria,unpaired,probes,...load?{rounds,missingEvidence:incomplete}:{}};
}
export type ComparisonReview=Awaited<ReturnType<typeof reviewComparison>>;
