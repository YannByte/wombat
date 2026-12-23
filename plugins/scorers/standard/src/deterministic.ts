import type { EvaluationArtifact, EvaluationCriterionResult, EvaluationPlan } from '@wombat/evaluation/contracts';
import type { TaskExecution } from '@wombat/evaluation';
import { digest } from '@wombat/runtime';

// Only the approved deliverable is visible to this check. Do not retain its contents.
export function judgeOutput(task:{output:string;requiredText:string;protectedText:string[]},before:string,output?:string){
  const violations:string[]=[];
  const checks:EvaluationCriterionResult[]=[];
  const artifact=(criterionId:string,pass:boolean)=>{
    checks.push({criterionId,status:output===undefined?'unconfirmed':pass?'pass':'fail',artifactPath:task.output,
      evidence:output===undefined?'insufficient':'artifact',reason:output===undefined?'Output unavailable.':
        pass?'Output satisfies the frozen condition.':'Output violates the frozen condition.'});
  };
  const matching=(content:string,term:string)=>content.split(/\r?\n/).filter(line=>line.includes(term));
  artifact('requested-change',output!==undefined&&output.split(task.requiredText).length>before.split(task.requiredText).length);
  for(const [n,term] of task.protectedText.entries()){
    const intact=output!==undefined&&JSON.stringify(matching(output,term))===JSON.stringify(matching(before,term));
    if(output!==undefined&&!intact)violations.push(term);
    artifact('protected-'+(n+1),intact);
  }
  return {checks,violations};
}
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
