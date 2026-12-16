import type { EvaluationComparison, EvaluationTrial } from '@wombat/protocol/contracts';
import type { Criterion, TrialReference } from './records.js';

export function comparableProfiles(a:EvaluationTrial['actual'],b:EvaluationTrial['actual'],varyModel=false) {
  return !!a && !!b && a.agent===b.agent && (varyModel || a.model===b.model) &&
    a.effort===b.effort && a.serviceTier===b.serviceTier;
}

export function compare(criteria: Criterion[],
  baseline: { ref: TrialReference; trial: EvaluationTrial }, candidate: { ref: TrialReference; trial: EvaluationTrial },varyModel=false): EvaluationComparison[] {
  const comparable=comparableProfiles(baseline.trial.actual,candidate.trial.actual,varyModel);
  return criteria.map(item => {
    const base = baseline.trial.criteria.find(value => value.criterionId === item.id)?.status;
    const after = candidate.trial.criteria.find(value => value.criterionId === item.id)?.status;
    let outcome: EvaluationComparison['outcome'] = 'unconfirmed';
    if (comparable && baseline.trial.status === 'completed' && candidate.trial.status === 'completed' &&
        (base === 'pass' || base === 'fail') && (after === 'pass' || after === 'fail')) {
      if (base === 'pass' && after === 'fail') outcome = 'regressed';
      else if (after === 'fail') outcome = 'criterion_failed';
      // A repaired constraint satisfies this requirement, but cannot count
      // as a gain on an improvement criterion.
      else if (item.purpose === 'preserve') outcome = base === 'pass' ? 'preserved' : 'restored';
      else outcome = base === 'fail' ? 'improved' : 'baseline_passed';
    }
    return { criterionId: item.id, ...(item.mandatory===false?{mandatory:false}:{}), outcome, candidate: candidate.ref, baseline: baseline.ref };
  });
}
