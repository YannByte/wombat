import type { EvaluationArtifact, EvaluationCriterionResult, EvaluationPlan } from '@wombat/evaluation/contracts';
import type { TaskExecution } from '@wombat/evaluation';
import { digest } from '@wombat/runtime';

type Criterion=EvaluationPlan['criteria'][number];

export function judge(criteria: readonly Criterion[], execution: Readonly<TaskExecution>, artifacts: readonly EvaluationArtifact[]): EvaluationCriterionResult[] {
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
      const successful = finished.find(event => event.exitCode === 0);
      const success = !!successful;
      const cited=successful?[successful,...finished]:finished;
      return { criterionId, status: success ? 'pass' : 'fail', evidence: 'command',
        itemIds: [...new Set(cited.map(event => event.itemId))].slice(0, 12),
        reason: success ? 'The agent recorded successful command completion.' : 'The agent recorded a nonzero exit.' };
    }
    if (observed.length || !execution.traceComplete || execution.status !== 'completed') {
      return { criterionId, status: 'unconfirmed', evidence: 'insufficient', itemIds: [...new Set(observed.map(event => event.itemId))].slice(0, 12),
        reason: 'There is no conclusive command completion evidence.' };
    }
    return { criterionId, status: 'fail', evidence: 'complete_trace', reason: 'The command was absent from the complete agent trace.' };
  });
}
