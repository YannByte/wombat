import {revisions,parentOf,type Choice,type ExecutionContext} from './batch-context.js';
import {candidateEvidence,executionCandidate} from './prerequisite.js';
import {CoreError, type EvaluationRun, type ExplorationBatch} from '@wombat/protocol/contracts';
import {sameAssessment} from '@wombat/evaluation';
import {InputPending,settings} from '@wombat/runtime';
import {reserveBatch,settleBranch} from '../batch.js';

export async function probe(input:ExecutionContext, round:ExplorationBatch, start:string|null,
  branchCost:number, reserved:number, recordOutcome:(choice:Choice,run:EvaluationRun)=>void) {
  const {evaluation,plan,task,ports,report,checkpoint,signal,cancellation,remaining,progress,evaluateTask,check}=input;
  const scoped=ports.trial;
  const {baseline}=report;
  const freeze=async (choice:Choice,evidence:NonNullable<ReturnType<typeof candidateEvidence>>,content:string)=>{
    if (choice.evaluationId) return {evidence,choice,evaluationId:choice.evaluationId};
    const proposal={before:start,after:content};
    const {prompt,source}=task;
    // Removing a dependency from a proposal must not change the comparison inputs.
    const files=plan.inputs.map(input=>input.path);
    const child = await evaluateTask({ action: 'evaluation_plan', operationId:choice.attemptId, companions:plan.companions, staticCheck:plan.staticCheck?.reference, ...parentOf(choice), agent: plan.agent, model: plan.model,
      ...settings(plan),reviewerAgent:plan.reviewerAgent,reviewerEffort:plan.reviewerEffort,reviewerSpeed:plan.reviewerSpeed,effectiveScope:plan.effectiveScope,userFiles:task.userFiles,requires:plan.requires,criteria: task.criteria, lessons: plan.lessons, taskKey: plan.taskKey, prompt, files, source, baseline, blind: plan.blind, trialTimeoutMs: plan.trialTimeoutMs,
      runTimeoutMs: plan.runTimeoutMs, maxAttempts: plan.maxAttempts }, { ...scoped,...evidence,probeOnly:plan.probeOnly,edit:proposal }, signal);
    choice.evaluationId = child.plan.evaluationId;
    checkpoint();
    return { evidence,choice, evaluationId: child.plan.evaluationId };
  };
  type Branch=Awaited<ReturnType<typeof freeze>> & {prior?:EvaluationRun};
  const evaluate = async ({ evidence,choice, evaluationId, prior }: Branch) => {
    if (cancellation.aborted) return;
    if (signal.aborted || remaining()<=0) {
      settleBranch(report,choice,choice.allocation!.spent,true);
      choice.reason = 'CANCELLED';
      return;
    }
    progress?.('execute '+choice.attemptId);
    const { run } = await evaluateTask(prior ?
      {action:'evaluation_resume',evaluationId,runId:prior.runId,requestId:'resume-'+prior.segmentId} :
      {action:'evaluation_run',evaluationId,requestId:round.requestId},{...scoped,...evidence,sessionAllowance:choice.allocation!.allocated},signal);
    if (!run) throw new CoreError('INVALID_RECORD','The child evaluation did not return a run.');
    recordOutcome(choice,run);
  };
  // Lock every proposed revision against the same reference before exposing any new task result.
  const frozen:Awaited<ReturnType<typeof freeze>>[]=[];
  for (const choice of revisions(round)) {
    if (signal.aborted) return;
    if (choice.reason!=='PENDING_EXECUTION') continue;
    const evidence=candidateEvidence(plan,choice,input.inspectCandidate);
    if (!evidence) {checkpoint();continue;}
    const revision=executionCandidate(ports.candidateForEvaluation,choice);
    if (!revision) {checkpoint();continue;}
    if (revision.additionalFiles?.some(f=>ports.assets.layout.component(plan.agent,f.path)?.trial==='unsupported')) {
      choice.eligible=false;
      choice.reason='COMPONENT_UNAVAILABLE';
      checkpoint();
      continue;
    }
    frozen.push(await freeze(choice,evidence,revision.candidate));
  }
  const dispatch=async (branches:typeof frozen)=>{
    // A child may have committed before its parent checkpoint. Recover its
    // result before asking for any new sessions, even if the budget is full.
    const batch:Branch[]=[];
    for (const branch of branches) {
      const {choice,evaluationId}=branch;
      if (!choice.allocation) {batch.push(branch);continue;}
      const {plan:child,run}=await evaluateTask({action:'evaluation_status',evaluationId},scoped,signal);
      if (child.parentRun?.kind!=='exploration'||child.parentRun.id!==baseline.runId||
          child.changeId!==choice.changeId || child.revision!==choice.revision ||
          !sameAssessment(child.baseline,baseline) || child.assemblySha256!==ports.assemblySha256)
        throw new CoreError('CHANGE_CONFLICT','The child evaluation belongs to a different proposal.');
      if (run?.status==='running') throw new CoreError('WORKSPACE_BUSY','The child still has a live worker.');
      if (run && !run.recoverable) recordOutcome(choice,run);
      else {
        if (run) settleBranch(report,choice,run.sessions,false);
        batch.push({...branch,prior:run});
      }
    }
    if (!batch.length) return;
    reserveBatch(report,batch.map(item=>item.choice),branchCost,reserved);
    checkpoint();
    // Never close the lease while a sibling is still writing evidence.
    const width=report.budget.maxConcurrency??2;
    const outcomes:PromiseSettledResult<void>[]=[];
    for (let offset=0;offset<batch.length&&!signal.aborted;offset+=width) {
      check();
      if (signal.aborted) break;
      outcomes.push(...await Promise.allSettled(batch.slice(offset,offset+width).map(evaluate)));
      check();
      if (outcomes.some(item=>item.status==='rejected')) break;
    }
    const failures=outcomes.filter(item=>item.status==='rejected');
    const failed=failures.find(item=>!(item.reason instanceof InputPending))??failures[0];
    if (failed) {
      for (const {choice,evaluationId} of batch) {
        if (!choice.allocation?.closed && !cancellation.aborted && !(failed.reason instanceof InputPending)) {
          const {sessions:spent}=evaluation.childUsage(evaluationId,{project:plan.project,parentRunId:baseline.runId,
            changeId:choice.changeId,revision:choice.revision,baseline});
          settleBranch(report,choice,spent,true);
        }
      }
      throw failed.reason;
    }
  };
  await dispatch(frozen);
}
