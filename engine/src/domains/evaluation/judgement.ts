import type { EvaluationArtifact, EvaluationComparison, EvaluationCriterionResult, EvaluationTrial } from '@wombat/protocol';
import { digest } from '../../infra/workspace-files.js';
import type { TaskExecution } from '../../hosts/ports.js';
import type { Criterion, TrialReference } from './records.js';

export function judge(criteria: Criterion[], execution: TaskExecution, artifacts: EvaluationArtifact[]): EvaluationCriterionResult[] {
  return criteria.map(item => {
    const criterionId = item.id;
    if (item.kind !== 'command') {
      const seen = artifacts.find(artifact => artifact.path === item.path);
      const artifactPath = item.path;
      if (!seen || seen.status === 'unreadable' || seen.partial || execution.status !== 'completed') {
        return { criterionId, status: 'unconfirmed', evidence: 'insufficient', artifactPath,
          reason: 'The selected artifact has no complete, readable observation.' };
      }
      if (seen.status === 'missing') {
        return { criterionId, status: 'fail', evidence: 'artifact', artifactPath, reason: 'The selected artifact was not produced.' };
      }
      if (seen.status === 'unchanged') {
        return { criterionId, status: 'unconfirmed', evidence: 'insufficient', artifactPath,
          reason: 'The artifact matches a file in the frozen task snapshot.' };
      }
      if (item.kind === 'content') return { criterionId, status: 'unconfirmed', evidence: 'insufficient', artifactPath,
        reason: 'Independent content review is required.' };
      const matches = !item.expectedSha256 || item.expectedSha256 === seen.sha256;
      return { criterionId, status: matches ? 'pass' : 'fail', evidence: 'artifact', artifactPath,
        reason: matches ? 'The trial produced the selected artifact.' : 'The produced artifact has a different fingerprint.' };
    }
    const commandSha256 = digest(item.command);
    const observed = execution.commands.filter(event => event.commandSha256 === commandSha256);
    const finished = observed.filter(event => event.phase === 'finished' && event.exitCode !== undefined);
    if (finished.length) {
      const success = finished.some(event => event.exitCode === 0);
      return { criterionId, status: success ? 'pass' : 'fail', evidence: 'command',
        itemIds: [...new Set(finished.map(event => event.itemId))].slice(0, 12),
        reason: success ? 'The host recorded successful command completion.' : 'The host recorded a nonzero exit.' };
    }
    if (observed.length || !execution.traceComplete || execution.status !== 'completed') {
      return { criterionId, status: 'unconfirmed', evidence: 'insufficient', itemIds: [...new Set(observed.map(event => event.itemId))].slice(0, 12),
        reason: 'There is no conclusive command completion evidence.' };
    }
    return { criterionId, status: 'fail', evidence: 'complete_trace', reason: 'The command was absent from the complete host trace.' };
  });
}

export function compare(criteria: Criterion[],
  baseline: { ref: TrialReference; trial: EvaluationTrial }, candidate: { ref: TrialReference; trial: EvaluationTrial }): EvaluationComparison[] {
  return criteria.map(item => {
    const base = baseline.trial.criteria.find(value => value.criterionId === item.id)?.status;
    const after = candidate.trial.criteria.find(value => value.criterionId === item.id)?.status;
    let outcome: EvaluationComparison['outcome'] = 'unconfirmed';
    if (baseline.trial.status === 'completed' && candidate.trial.status === 'completed' &&
        (base === 'pass' || base === 'fail') && (after === 'pass' || after === 'fail')) {
      if (base === 'pass' && after === 'fail') outcome = 'regressed';
      else if (after === 'fail') outcome = 'criterion_failed';
      else if (item.purpose === 'preserve') outcome = base === 'pass' ? 'preserved' : 'criterion_failed';
      else outcome = base === 'fail' ? 'improved' : 'baseline_passed';
    }
    return { criterionId: item.id, outcome, candidate: candidate.ref, baseline: baseline.ref };
  });
}
