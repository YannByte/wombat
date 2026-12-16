import type {EvaluationRun} from '@wombat/protocol/contracts';

import type {Choice} from './services/batch-context.js';
export function eligibility(run?:EvaluationRun) {
  if (run?.status!=='completed'||!run.candidate) return run?.reason??'EXECUTION_INCOMPLETE';
  const required=run.comparisons.filter(item=>item.mandatory!==false);
  const rejected=required.find(item=>item.outcome==='regressed')??
    required.find(item=>item.outcome==='criterion_failed');
  if (rejected) return rejected.outcome;
  if (!required.length||required.some(item=>item.outcome==='unconfirmed')) return 'unconfirmed';
  return required.some(item=>item.outcome==='improved')?'improved':'NO_IMPROVEMENT';
}

export function validationDecision(summary:NonNullable<Choice['summary']>) {
  const required=summary.cases.filter(item=>item.purpose!=='observe');
  if (required.some(item=>item.regressions.length||item.outcome==='regressed')) return 'VALIDATION_REGRESSION';
  if (required.some(item=>item.failures.length)) return 'VALIDATION_FAILED';
  if (required.some(item=>item.valid!==item.planned||item.outcome==='incomparable'||item.outcome==='unconfirmed'))
    return 'VALIDATION_INCOMPLETE';
  return required.some(item=>item.purpose==='improve'&&item.outcome==='improved')?'improved':'NO_IMPROVEMENT';
}
