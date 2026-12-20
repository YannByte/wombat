import {CoreError,type ExplorationResult} from '@wombat/protocol/contracts';
import {fingerprint,settings} from '@wombat/runtime';
import type {ExecutionContext} from './batch-context.js';
import {reservePair,settleBranch} from '../batch.js';

type Control=NonNullable<ExplorationResult['controls']>[number];

// Baseline repetitions and an explicit keep of the original both require a fresh execution.
export async function controlTrial(input:ExecutionContext,slot:string,prior:Control|undefined,
    save:(control:Control)=>void,protectedCalls:number) {
  const {report,plan,ports,task,evaluateTask,checkpoint,signal,check}=input;
  const operationId=fingerprint({baseline:report.baseline,slot});
  const scope={...ports.trial,probeOnly:true};
  let control=prior;
  if (!control) {
    const {plan:child}=await evaluateTask({action:'evaluation_plan',mode:'baseline',project:plan.project,target:plan.target,companions:plan.companions,
      operationId,agent:plan.agent,model:plan.model,...settings(plan),staticCheck:plan.staticCheck?.reference,
      requires:plan.requires,prompt:task.prompt,source:task.source,criteria:task.criteria,files:plan.inputs.map(f=>f.path),lessons:plan.lessons,
      taskKey:plan.taskKey,effectiveScope:plan.effectiveScope,userFiles:task.userFiles,blind:plan.blind,
      reviewerAgent:plan.reviewerAgent,reviewerSpeed:plan.reviewerSpeed,reviewerEffort:plan.reviewerEffort,
      trialTimeoutMs:plan.trialTimeoutMs,runTimeoutMs:plan.runTimeoutMs,maxAttempts:plan.maxAttempts},scope,signal);
    control={operationId,evaluationId:child.evaluationId,allocation:{allocated:0,spent:0,closed:false}};
    save(control);
    checkpoint();
  }
  if (control.operationId!==operationId) throw new CoreError('INVALID_RECORD','Wrong control slot.');
  if (control.trial || control.allocation.closed) return control.trial;
  const {evaluationId,allocation}=control;
  const state=await evaluateTask({action:'evaluation_status',evaluationId},scope,signal);
  if (!state.plan.probeOnly || state.plan.parentRun?.id!==report.baseline.runId || state.plan.mode!=='baseline')
    throw new CoreError('INVALID_RECORD','Control belongs to another exploration.');
  let run=state.run;
  if (run?.status==='running') throw new CoreError('WORKSPACE_BUSY','Control is still running.');
  if (run) settleBranch(report,control,run.sessions,false);
  if (!run || run.recoverable) {
    check();
    if (!reservePair(report,allocation,Math.min(state.plan.maxSessions,allocation.spent+1),protectedCalls))
      throw new CoreError('SESSION_LIMIT','Insufficient sessions for a control.');
    checkpoint();
    run=(await evaluateTask(run?{action:'evaluation_resume',evaluationId,runId:run.runId,requestId:'resume-'+run.segmentId}:
      {action:'evaluation_run',evaluationId,requestId:operationId},{...scope,sessionAllowance:allocation.allocated},signal)).run;
  }
  if (!run) throw new CoreError('INVALID_RECORD','No control execution.');
  // The child can exhaust this request's step window before the parent polls it.
  check();
  settleBranch(report,control,run.sessions,!run.recoverable);
  if (run.recoverable) {
    control.reason=run.reason;
    checkpoint();
    return;
  }
  if (run.status==='completed' && run.probe) {
    input.evaluation.probeEvidence(run.probe.reference,report.baseline);
    control.trial=run.probe.reference;
  } else control.reason=run.reason??'CONTROL_INCOMPLETE';
  checkpoint();
  return control.trial;
}
