import type {EvaluationRun} from '@wombat/protocol/contracts';

export function eligibility(run?:EvaluationRun) {
  if (run?.status!=='completed'||!run.candidate) return run?.reason??'EXECUTION_INCOMPLETE';
  const required=run.comparisons.filter(item=>item.mandatory!==false);
  const rejected=required.find(item=>item.outcome==='regressed')??
    required.find(item=>item.outcome==='criterion_failed');
  if (rejected) return rejected.outcome;
  if (!required.length||required.some(item=>item.outcome==='unconfirmed')) return 'unconfirmed';
  return required.some(item=>item.outcome==='improved')?'improved':'NO_IMPROVEMENT';
}
