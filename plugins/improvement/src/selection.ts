import {sameAssessment} from '@wombat/evaluation';
import type {EvaluationRun,ExplorationRound,ExplorationResult} from '@wombat/protocol/contracts';

type Choice=ExplorationRound['candidates'][number];
type Ref=ExplorationResult['baseline'];
type Selection=NonNullable<ExplorationRound['selection']>;

export function eligibility(run?:EvaluationRun) {
  if (run?.status!=='completed'||!run.candidate) return run?.reason??'EXECUTION_INCOMPLETE';
  const rejected=run.comparisons.find(item=>item.outcome==='regressed')??
    run.comparisons.find(item=>item.outcome==='criterion_failed');
  if (rejected) return rejected.outcome;
  if (!run.comparisons.length||run.comparisons.some(item=>item.outcome==='unconfirmed')) return 'unconfirmed';
  return run.comparisons.some(item=>item.outcome==='improved')?'improved':'NO_IMPROVEMENT';
}

export function validationDecision(summary:NonNullable<Choice['summary']>) {
  const required=summary.cases.filter(item=>item.purpose!=='observe');
  if (required.some(item=>item.regressions.length||item.outcome==='regressed')) return 'VALIDATION_REGRESSION';
  if (required.some(item=>item.failures.length)) return 'VALIDATION_FAILED';
  if (required.some(item=>item.valid!==item.planned||item.outcome==='incomparable'||item.outcome==='unconfirmed'))
    return 'VALIDATION_INCOMPLETE';
  return required.some(item=>item.purpose==='improve'&&item.outcome==='improved')?'improved':'NO_IMPROVEMENT';
}

// A preference can only break a trade-off between fully qualified choices.
// Without a priority, require one better target and no worse target.
function dominates(left:Choice,right:Choice,priority:string[]) {
  const a=left.summary?.cases.filter(item=>item.purpose==='improve');
  const b=right.summary?.cases.filter(item=>item.purpose==='improve');
  if (!a || !b || a.length!==b.length) return false;
  const differences=new Map<string,number>();
  for (const item of a) {
    const other=b.find(c=>c.caseId===item.caseId && c.revision===item.revision && c.metric===item.metric);
    if (item.candidate===undefined || other?.candidate===undefined) return false;
    differences.set(item.caseId,item.candidate-other.candidate);
  }
  for (const id of priority) {
    const delta=differences.get(id);
    if (delta) return delta>0;
  }
  const values=[...differences.values()];
  return values.some(v=>v>0)&&values.every(v=>v>=0);
}

export function rankRevisions(baseline:Ref,previous:Ref,choices:Choice[],verify:(choice:Choice)=>string|undefined,priority:string[]=[]):{selection:Selection;winners:Choice[]} {
  const eligible:Ref[]=[];
  const candidates:Choice[]=[];
  const excluded:Selection['excluded']=[];
  const revisions=new Set<string>();
  for (const choice of choices) {
    const {proposalId,revision,verification}=choice;
    if (!choice.eligible||!verification) {
      excluded.push({proposalId,reason:choice.reason});
      continue;
    }
    const reason=verify(choice);
    if (reason||revisions.has(revision)) {
      excluded.push({proposalId,reason:reason??'DUPLICATE_REVISION'});
      continue;
    }
    revisions.add(revision);
    eligible.push(verification);
    candidates.push(choice);
  }
  const retained=eligible.find(ref=>sameAssessment(ref,previous));
  const winners=candidates.filter(c=>!candidates.some(other=>other!==c&&dominates(other,c,priority)));
  const selected=winners.length===1?winners[0].verification!:retained??baseline;
  const reason=selected===retained?'retain_current':winners.length===1?'improved':eligible.length?'tie':'retain_baseline';
  const selection:Selection={previous,selected,reason,eligible,excluded};
  return {selection,winners};
}

export function selectRevision(...args:Parameters<typeof rankRevisions>):Selection {
  return rankRevisions(...args).selection;
}

// Accept a preference only if one candidate beats every other tied contender.
// Ties, missing pairs and cycles keep the deterministic recommendation.
export function preferWinner(rank:ReturnType<typeof rankRevisions>,beats:(left:Choice,right:Choice)=>boolean):Selection {
  const {winners,selection}=rank;
  if (winners.length<2) return selection;
  const winner=winners.find(a=>winners.every(b=>a===b || beats(a,b)));
  if (!winner) return selection;
  const selected=winner.verification!;
  return {...selection,selected,reason:sameAssessment(selected,selection.previous)?'retain_current':'blind_preference'};

}
