import {completedVerification,withholdRecommendation} from './run-state.js';
import {revisions,type Choice} from './batch-context.js';
import type {ImprovementPorts} from './plan-exploration.js';
import {sameTrial} from './selection.js';
import {candidateEvidence} from './prerequisite.js';
import {readImprovement,type ValidationPlan} from './improvement-plan.js';
import type { WorkspaceService } from '@wombat/workspace';
type Cases=Pick<WorkspaceService['assets'],'frozenCase'>;
import type {ImprovementStorage} from '../storage.js';
import type { EvaluationEvidence,EvaluationReader } from '../service.js';
import type { EvaluateTask } from '@wombat/evaluation';
import {settings} from '@wombat/runtime';
import { fingerprint } from '@wombat/runtime';
import { CoreError, type EvaluationPlan, type ExplorationResult } from '@wombat/protocol/contracts';
import {validationSample,sameAssessment,summarizePairs,type Sample} from '@wombat/evaluation';
import {InputPending} from '@wombat/runtime';
import { reservePair, settleBranch } from '../batch.js';
import { validationDecision } from '../selection.js';
import { openExploration } from './exploration-record.js';

type Ref=ExplorationResult['baseline'];
type Case=NonNullable<ValidationPlan['validation']>['cases'][number];
const invalid=()=>new CoreError('CHANGE_UNVERIFIED','The frozen validation set has no complete qualifying comparison.');

function pairs(plan:ValidationPlan) {
  return plan.validation!.cases.flatMap(item=>Array.from({length:item.repetitions},(_,i)=>({
    item,repetition:i+1,targeted:!plan.probeOnly && item.caseId===plan.fixture?.caseId && i===0,
  })));
}

function checkPair(plan:ValidationPlan,baseline:Ref,choice:Choice,item:Case,child:EvaluationPlan) {
  if (child.probeOnly || child.parentRun?.kind!=='exploration'||child.parentRun.id!==baseline.runId ||
      child.effort!==plan.effort || child.speed!==plan.speed || child.reviewerEffort!==plan.reviewerEffort || child.reviewerSpeed!==plan.reviewerSpeed ||
      child.project!==plan.project || child.agent!==plan.agent || child.model!==plan.model ||
      child.target!==plan.target || child.changeId!==choice.changeId || child.revision!==choice.revision ||
      child.assemblySha256!==plan.assemblySha256 || child.agentVersion!==plan.agentVersion ||
      child.reviewerAgent!==plan.reviewerAgent || child.reviewerBinding!==plan.reviewerBinding ||
      child.isolation!==plan.isolation || child.reviewerModel!==plan.reviewerModel ||
      child.effectiveScope!==plan.effectiveScope || child.trialTimeoutMs!==plan.trialTimeoutMs ||
      (item.caseId===plan.fixture?.caseId && fingerprint([child.source])!==fingerprint([plan.source])) ||
      child.fixture?.caseId!==item.caseId || child.fixture.revision!==item.revision) throw invalid();
}

// Reconstruct every required pair from its original sealed assessments. The
// summary on a proposal is presentation data, never authority to write a file.
function summarize(assets:Cases, evaluation: EvaluationEvidence, plan:ValidationPlan,baseline:Ref,choice:Choice) {
  const seen=new Set<string>();
  const rows:Sample[]=pairs(plan).map(({item,repetition,targeted})=>{
    const row={...item,repetition,metric:item.purpose==='improve'?'target_pass' as const:'task_pass' as const};
    const sample=choice.samples?.find(s=>s.caseId===item.caseId && s.repetition===repetition);
    const ref=targeted?choice.verification:sample?.verification;
    if (!ref) return {...row,gap:sample?.reason??'MISSING_PAIR'};
    try {
      if (seen.has(ref.trialId) || ref.evaluationId!==(targeted?choice.evaluationId:sample?.evaluationId)) throw invalid();
      seen.add(ref.trialId);
      const {plan:child,run,trial,base}=evaluation.trialEvidence(ref);
      if (!base || !run.baseline || targeted && !sameAssessment(run.baseline,baseline)) throw invalid();
      checkPair(plan,baseline,choice,item,child);
      assets.frozenCase(plan.project,item,plan.validation!.suite);
      return {...row,...validationSample(child,run,base,trial,item.purpose)};
    } catch (error) {
      if (!(error instanceof CoreError)) throw error;
      return {...row,gap:error.code};
    }
  });
  return summarizePairs(rows);
}

export function verifyCoverage(assets:Cases, evaluation: EvaluationEvidence, plan:ValidationPlan,baseline:Ref,choice:Choice) {
  if (!plan.validation) return;
  const summary=summarize(assets, evaluation, plan,baseline,choice);
  if (!choice.summary || validationDecision(summary)!=='improved' || fingerprint(summary)!==fingerprint(choice.summary)) throw invalid();
}

function selectedChoice(report:ExplorationResult) {
  const choices=report.batches.flatMap(revisions);
  if (!report.selection) return choices.find(c=>c.attemptId===report.final?.attemptId && c.verification);
  const ref=report.selection?.selected;
  return ref && report.selection?.pool.some(t=>sameTrial(t,ref))?
    choices.find(c=>sameTrial(c.probe,ref)):undefined;
}

function recommendationValid(report:ExplorationResult,plan:ValidationPlan,assets:Cases,evaluation:EvaluationEvidence,ref:Ref,
    change:{changeId:string;revision:string}) {
  const c=selectedChoice(report);
  const evidence=plan.probeOnly?c?.samples?.find(s=>s.caseId===plan.fixture?.caseId && s.repetition===1)?.verification:c?.verification;
  if (!c?.eligible || report.final?.attemptId!==c.attemptId || c.changeId!==change.changeId || c.revision!==change.revision || !completedVerification(report) ||
      report.final?.status!=='recommended' || !sameAssessment(report.final.verification,ref) ||
      !sameAssessment(evidence,ref) || !sameAssessment(report.recommendation?.verification,ref)) throw invalid();
  verifyCoverage(assets,evaluation,plan,report.baseline,c);
}

// Evidence can go stale. Never replace a sealed winner with another candidate.
export function reviewedExploration(transaction:ImprovementStorage,assets:Cases,evaluation:EvaluationEvidence,report:ExplorationResult):ExplorationResult {
  withholdRecommendation(report);
  const rec=report.recommendation;
  if (!rec) return report;
  const base=evaluation.readPlan(report.baseline.evaluationId);
  const plan={...base,validation:readImprovement(transaction,base).validation};
  try {
    evaluation.requireVerifiedChange(rec.verification,{...rec,project:plan.project,baseline:report.baseline},!!plan.probeOnly && !!plan.validation);
    recommendationValid(report,plan,assets,evaluation,rec.verification,rec);
    return report;
  } catch (error) {
    if (!(error instanceof CoreError)) throw error;
    return {...report,recommendation:undefined,final:{status:'unverified',attemptId:report.final?.attemptId,reason:error.code},
      runState:report.runState && {...report.runState,reason:'no_progress'}};
  }
}

export function requireQualifiedChange(transaction: ImprovementStorage, evaluation: EvaluationEvidence, assets:Cases, ref:Ref,change:Parameters<EvaluationEvidence['requireVerifiedChange']>[1]) {
  if (!change.baseline) return evaluation.requireVerifiedChange(ref,change);
  const base=evaluation.readPlan(change.baseline.evaluationId);
  if (base.contextSha256) {
    const plan={...base,validation:readImprovement(transaction,base).validation};
    const {report}=openExploration(transaction, evaluation, change.baseline);
    recommendationValid(report,plan,assets,evaluation,ref,change);
    return evaluation.requireVerifiedChange(ref,change,!!plan.probeOnly && !!plan.validation);
  }
  return evaluation.requireVerifiedChange(ref,change);
}

type Context={
  inspectCandidate?:import('./plan-exploration.js').ImprovementPorts['inspectCandidate'];
  plan:ValidationPlan;report:ExplorationResult;ports:ImprovementPorts;evaluate:EvaluateTask;
  checkpoint():void;check():void;signal:AbortSignal;
};

// A probe never substitutes for a graded primary pair. Only the selected revision
// receives the frozen primary Case, repetitions and regression Cases.
export async function validateChoices(assets:Cases, evaluation: EvaluationReader, ctx:Context,choices:Choice[]) {
  const {plan,report,ports,evaluate,checkpoint,check,signal}=ctx;
  const {baseline}=report;
  if (!plan.validation) return;
  const remaining=pairs(plan).filter(p=>!p.targeted)
    .sort((a,b)=>Number(a.item.purpose==='observe')-Number(b.item.purpose==='observe'));
  for (const {item,repetition} of remaining) for (const choice of choices) {
    if (choice.reason!=='PENDING_VALIDATION') continue;
    check();
    if (signal.aborted) return;
    const {caseId}=item;
    const samples=choice.samples??=[];
    let sample=samples.find(s=>s.caseId===caseId&&s.repetition===repetition);
    if (sample?.allocation.closed) continue;
    const fixture=assets.frozenCase(plan.project,item,plan.validation.suite);
    const evidence=candidateEvidence(plan,choice,ctx.inspectCandidate);
    if (!evidence) {checkpoint();continue;}
    const scoped={...ports.trial,...evidence,fixture,probeOnly:undefined};
    if (!sample) {
      if (report.sessions>=report.budget.maxSessions) continue;
      const operationId=fingerprint({proposal:choice.attemptId,caseId,repetition});
      const {plan:child}=await evaluate({action:'evaluation_plan',operationId,staticCheck:plan.staticCheck?.reference,agent:plan.agent,model:plan.model,...settings(plan),reviewerAgent:plan.reviewerAgent,reviewerEffort:plan.reviewerEffort,reviewerSpeed:plan.reviewerSpeed,
        changeId:choice.changeId,revision:choice.revision,trialTimeoutMs:plan.trialTimeoutMs,
        ...(caseId===plan.fixture?.caseId?{lessons:plan.lessons,taskKey:plan.taskKey,
          source:plan.source && {path:plan.source.path,line:plan.source.line}}:{}),
        prompt:fixture.prompt!,criteria:fixture.criteria!,blind:fixture.blind,files:fixture.inputs.map(f=>f.path)},scoped,signal);
      checkPair(plan,baseline,choice,item,child);
      sample={caseId,repetition,evaluationId:child.evaluationId,allocation:{allocated:0,spent:0,closed:false}};
      samples.push(sample);
      checkpoint();
    }
    const {evaluationId,allocation}=sample;
    const {plan:child,run:prior}=await evaluate({action:'evaluation_status',evaluationId},scoped,signal);
    checkPair(plan,baseline,choice,item,child);
    if (prior?.status==='running') throw new CoreError('WORKSPACE_BUSY','A validation worker is still active.');
    let run=prior;
    if (run) settleBranch(report,sample,run.sessions,false);
    if (!run || run.recoverable) {
      const minimum=child.specs.length*(child.criteria.some(c=>c.kind==='content')?2:1)+Number(!!child.blind);
      if (!reservePair(report,allocation,child.maxSessions) || !run && allocation.allocated<minimum) {
        allocation.closed=true;
        sample.reason='SESSION_LIMIT';
        checkpoint();
        continue;
      }
      checkpoint();
      const request=run?{action:'evaluation_resume' as const,evaluationId,runId:run.runId,requestId:'resume-'+run.segmentId}:
        {action:'evaluation_run' as const,evaluationId,requestId:choice.attemptId};
      run=(await evaluate(request,{...scoped,sessionAllowance:allocation.allocated},signal)).run;
    }
    if (!run) throw invalid();
    check();
    const waiting=run.status==='awaiting_review';
    settleBranch(report,sample,run.sessions,!waiting&&!signal.aborted);
    if (run.status==='completed') {
      sample.verification=run.candidate;
      delete sample.reason;
    } else sample.reason=run.reason??'VALIDATION_INCOMPLETE';
    checkpoint();
    if (signal.aborted) return;
    if (waiting) throw new InputPending();
  }
  for (const choice of choices) {
    if (choice.reason!=='PENDING_VALIDATION' || signal.aborted) continue;
    choice.summary=summarize(assets, evaluation, plan,baseline,choice);
    choice.reason=validationDecision(choice.summary);
    choice.eligible=choice.reason==='improved';
    checkpoint();
  }
}

export async function finalize(assets:Cases,evaluation:EvaluationReader,ctx:Context) {
  const {plan,report,checkpoint,signal}=ctx;
  if (report.final && report.final.status!=='pending') return;
  const choice=selectedChoice(report);
  if (!choice) {
    const original=!!report.selection?.selected;
    report.final={status:original?'retained':'unverified',reason:original?'KEPT_ORIGINAL':report.selection?.reason??'NO_CANDIDATE'};
    return;
  }
  if (plan.probeOnly && !plan.validation) {
    report.final={status:'unverified',reason:'NO_VALIDATION_PLAN'};
    return;
  }
  if (!report.final) {
    report.final={attemptId:choice.attemptId,status:'pending',reason:'PENDING_VALIDATION'};
    if (plan.probeOnly) choice.reason='PENDING_VALIDATION';
    checkpoint();
  }
  if (choice.reason==='PENDING_VALIDATION') await validateChoices(assets,evaluation,ctx,[choice]);
  if (signal.aborted) return;
  const verification=plan.probeOnly?choice.samples?.find(s=>s.caseId===plan.fixture?.caseId && s.repetition===1)?.verification:choice.verification;
  if (choice.eligible && verification) {
    evaluation.requireVerifiedChange(verification,{project:plan.project,baseline:report.baseline,changeId:choice.changeId,revision:choice.revision},!!plan.probeOnly && !!plan.validation);
    verifyCoverage(assets,evaluation,plan,report.baseline,choice);
    report.final={attemptId:choice.attemptId,status:'recommended',reason:choice.reason,verification};
    report.recommendation={changeId:choice.changeId,revision:choice.revision,verification};
  } else {
    const retained=['regressed','criterion_failed','VALIDATION_REGRESSION','VALIDATION_FAILED','NO_IMPROVEMENT'].includes(choice.reason);
    report.final={attemptId:choice.attemptId,status:retained?'retained':'unverified',reason:choice.reason,verification};
  }
  // The owner commits the result after the last workspace and cancellation checks.
}
