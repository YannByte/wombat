import {CoreError,type ComparisonRef,type ExplorationRound} from '@wombat/protocol/contracts';
import {fingerprint} from '@wombat/runtime';
import {preferenceOf} from '@wombat/evaluation';
import {preferWinner,type rankRevisions} from '../selection.js';
import type {EvaluationReader,EvaluationEvidence} from '../service.js';
import type {Choice,ExecutionContext} from './round.js';
import type {ValidationPlan} from './improvement-plan.js';

type Rank=ReturnType<typeof rankRevisions>;
type Pair={left:ComparisonRef['left'];right:ComparisonRef['right']};
type Match={first:Choice;second:Choice;pairs:Pair[]};
const key=(pair:Pair)=>fingerprint({left:pair.left,right:pair.right});
const invalid=()=>new CoreError('CHANGE_UNVERIFIED','The verified comparison no longer matches the selected revisions.');

function matches(plan:ValidationPlan,rank:Rank):Match[] {
  if (!plan.blind || rank.winners.length<2) return [];
  const primary=plan.validation?.cases.find(item=>item.caseId===plan.fixture?.caseId);
  function references(choice:Choice) {
    const refs=[choice.verification!];
    if (primary) for (let i=2;i<=primary.repetitions;i++) {
      const ref=choice.samples?.find(row=>row.caseId===primary.caseId && row.repetition===i)?.verification;
      if (!ref) throw invalid();
      refs.push(ref);
    }
    return refs;
  }
  // The primary deliverable cannot resolve an unapproved trade-off between Cases.
  const quality=rank.winners.map(choice=>fingerprint(choice.summary?.cases.filter(c=>c.purpose==='improve')
    .map(c=>[c.caseId,c.revision,c.metric,c.candidate])??[]));
  if (new Set(quality).size!==1) return [];
  const contenders=[...rank.winners].sort((a,b)=>a.revision.localeCompare(b.revision));
  return contenders.flatMap((first,i)=>contenders.slice(i+1).map(second=>{
    const right=references(second);
    const pairs=references(first).map((left,index)=>({left,right:right[index]}));
    return {first,second,pairs};
  }));
}

function decide(rank:Rank,groups:Match[],verified:Map<string,ComparisonRef>) {
  if (!groups.length) return rank.selection;
  const victories=new Map<Choice,Set<Choice>>();
  for (const {first,second,pairs} of groups) {
    const rows=pairs.map(pair=>verified.get(key(pair))).filter(row=>row!==undefined);
    if (rows.length!==pairs.length) return rank.selection;
    const preference=preferenceOf(rows);
    if (preference==='unconfirmed') return rank.selection;
    if (preference==='tie') continue;
    const [winner,other]=preference==='left'?[first,second]:[second,first];
    const defeated=victories.get(winner)??new Set<Choice>();
    defeated.add(other);
    victories.set(winner,defeated);
  }
  return preferWinner(rank,(a,b)=>!!victories.get(a)?.has(b));
}

export function recheckPreference(plan:ValidationPlan,rank:Rank,evaluation:EvaluationEvidence,refs:ComparisonRef[]) {
  const groups=matches(plan,rank);
  const verified=new Map<string,ComparisonRef>();
  for (const {pairs} of groups) for (const pair of pairs) {
    const prior=refs.find(row=>row.comparisonId===key(pair));
    if (!prior) continue;
    try {
      const record=evaluation.readComparison(plan.project,pair.left,pair.right);
      if (record && fingerprint(record)===fingerprint(prior)) verified.set(key(pair),record);
    } catch (error) {
      if (!(error instanceof CoreError) || error.code==='WORKSPACE_BUSY') throw error;
      return rank.selection;
    }
  }
  return decide(rank,groups,verified);
}

export async function compareContenders(input:ExecutionContext,plan:ValidationPlan,round:ExplorationRound,rank:Rank) {
  const {evaluation,ports,signal,report,checkpoint,check,reserveSession}=input;
  const groups=matches(plan,rank);
  const verified=new Map<string,ComparisonRef>();
  const pending:Pair[]=[];
  const gap=(reason:string)=>{if (!round.gaps.includes(reason)) round.gaps.push(reason);};
  const remember=(record:ComparisonRef)=>{
    verified.set(record.comparisonId,record);
    if (!report.rounds.some(r=>r.comparisons?.some(ref=>ref.comparisonId===record.comparisonId))) {
      (round.comparisons??=[]).push(record);
      checkpoint();
    }
    if (record.gap) gap(record.gap);
  };
  for (const {pairs} of groups) for (const pair of pairs) {
    const prior=evaluation.readComparison(plan.project,pair.left,pair.right);
    if (prior) remember(prior);
    else pending.push(pair);
  }
  if (pending.length>report.budget.maxSessions-report.sessions) {
    gap('COMPARISON_BUDGET_EXHAUSTED');
    return rank.selection;
  }
  for (const [index,pair] of pending.entries()) {
    check();
    if (signal.aborted) throw new CoreError('CANCELLED','Comparison interrupted.');
    const reserve=()=>{
      if (report.sessions+pending.length-index>report.budget.maxSessions)
        throw new CoreError('SESSION_LIMIT','The remaining comparisons have reserved these sessions.');
      reserveSession();
    };
    remember(await evaluation.compareBlind(plan.project,pair.left,pair.right,{...ports.trial,reserveSession:reserve},signal));
  }
  return decide(rank,groups,verified);
}
