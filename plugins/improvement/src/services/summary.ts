import type { ImprovementResult } from '../contracts.js';

export function improvementSummary(history: ImprovementResult) {
  const candidate =
    history.selection?.revision ?? (history.candidates.length === 1 ? history.candidates[0] : undefined);
  const proof = history.verification;
  const attempt =
    proof?.status === 'passed' &&
    candidate &&
    history.attempts.find(
      (a) =>
        a.attemptId === proof.attemptId &&
        a.revision?.changeId === candidate.changeId &&
        a.revision.revision === candidate.revision,
    );
  const verifiedRevision =
    attempt && proof.kind === 'static' && proof.recheckId && proof.recheckId === attempt.recheckId
      ? 'static'
      : attempt &&
          proof.kind === 'behavioral' &&
          proof.reference &&
          attempt.evidence &&
          proof.reference.trialId === attempt.evidence.trialId &&
          proof.reference.runId === attempt.evidence.runId &&
          proof.reference.evaluationId === attempt.evidence.evaluationId
        ? 'behavioral'
        : undefined;
  const observations = history.observations ?? [];
  const stage =
    history.reason === 'CANCELLED' || history.reason === 'STOPPED'
      ? 'cancelled'
      : history.runState?.status === 'failed'
        ? 'failed'
        : history.reason === 'TRIAL_READY' && history.status === 'stopped'
          ? 'trial_ready'
          : history.status;
  const trial =
    stage === 'trial_ready'
      ? {
          preserved: observations.filter((o) => o.outcome === 'preserved').length,
          unconfirmed: observations.filter((o) => o.outcome === 'unconfirmed').length,
          observed: observations.length,
          recommendation: observations.some((o) => o.outcome === 'regressed')
            ? 'keep_original'
            : 'verify_independently',
        }
      : undefined;
  return {
    candidate,
    verifiedRevision,
    stage,
    trial,
    regressions: history.observations?.filter((o) => o.outcome === 'regressed').length,
  };
}
