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

// Only link exact command mentions in the versioned change. Do not infer intent
// from adjacent lines or use the current working tree to fill historical gaps.
export function commandEdit(diff:string,command:string) {
  const lines=diff.split('\n');
  const matches:{file:string;before:number;after:number}[]=[];
  if(!/^[a-z]+(?: [a-z]+){1,2}$/.test(command))return;
  const token=new RegExp('(?:^|[\\s`"\\x27(])'+command+'(?=$|[\\s`"\\x27),.。])');
  for(let i=0;i<lines.length-1;){
    const old=lines[i++],next=lines[i++];
    const header=/^@@ -(\d+),(\d+) \+(\d+),(\d+) @@$/.exec(lines[i++]);
    if(!header||!next.startsWith('+++ b/')||!old.startsWith('--- '))return;
    const file=next.slice(6);
    const read=(prefix:string,count:number)=>{
      const body:string[]=[];
      while(body.length<count&&lines[i]?.startsWith(prefix)){
        body.push(lines[i++].slice(1));
        if(lines[i]==='\\ No newline at end of file')i++;
      }
      return body;
    };
    const before=read('-',Number(header[2])),after=read('+',Number(header[4]));
    if(before.length!==Number(header[2])||after.length!==Number(header[4]))return;
    const positions=(body:string[])=>body.flatMap((line,index)=>token.test(line)?[index]:[]);
    const a=positions(before),b=positions(after);
    if(!a.length&&!b.length)continue;
    if(a.length!==1||b.length!==1||before[a[0]]===after[b[0]])return;
    matches.push({file,before:Number(header[1])+a[0],after:Number(header[3])+b[0]});
  }
  return matches.length===1?{...matches[0],basis:'command_reference' as const}:undefined;
}

export async function reviewComparison(result:Result,load?:Load,diff?:string){
  const links=new Map<string,ReturnType<typeof commandEdit>>();
  function link(command?:string){
    if(!command||!diff)return;
    if(!links.has(command))links.set(command,commandEdit(diff,command));
    return links.get(command);
  }
  const stats=outcomes(result);
  const rows=result.kind==='suite'?result.rows.map(r=>({caseId:r.caseId,revision:r.revision,round:r.repetition,
    comparisons:r.status==='completed'&&!r.pair?.incomparable?r.comparisons:undefined})):
    [{caseId:result.plan.fixture?.caseId,revision:result.plan.fixture?.revision,round:1,comparisons:result.run?.comparisons}];
  type Group=Count&{caseId?:string;revision?:string;criterion:string;regressions:number[]};
  const groups=new Map<string,Group>();
  const total=zero();
  const rounds=[];
  let incomplete=false;
  for(const {caseId,revision,round,comparisons} of rows){
    for(const comparison of comparisons??[]){
      if(comparison.mandatory===false)continue;
      const {criterionId:criterion,outcome,baseline,candidate}=comparison;
      const key=JSON.stringify([caseId,revision,criterion]);
      const group=groups.get(key)??{...zero(),caseId,revision,criterion,regressions:[] as number[]};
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
    caseId:row.caseId,revision:row.revision,round:row.repetition,status:row.status,stats:row.stats,
    pair:row.pair,evaluations:row.skillEvaluationIds,quality:'unassessed' as const}]:[]):[];
  const gain=total.candidate>total.baseline;
  const gaps=stats.execution!=='completed'||!stats.complete||unpaired||incomplete||total.unknown;
  const recommendation=regression?'keep_original':
    gaps||!total.paired?'need_evidence':
    stats.verdict==='passed'&&gain?'adopt':'keep_original';
  return {recommendation,total,criteria,unpaired,probes,...load?{rounds,missingEvidence:incomplete}:{}};
}
export type ComparisonReview=Awaited<ReturnType<typeof reviewComparison>>;
