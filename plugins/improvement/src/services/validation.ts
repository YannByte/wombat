import type {ImprovementContext} from './plan-exploration.js';
import {candidateEvidence} from './prerequisite.js';
import {readImprovement,type ValidationPlan} from './improvement-plan.js';
import type { WorkspaceService } from '@wombat/workspace';
type Cases=Pick<WorkspaceService['assets'],'frozenCase'>;
import type {ImprovementStorage} from '../storage.js';
import type { EvaluationEvidence,EvaluationReader } from '../service.js';
import type { EvaluateTask } from '@wombat/evaluation';
import {settings} from '@wombat/runtime';
import { fingerprint } from '@wombat/runtime';
import { CoreError, type EvaluationPlan, type ExplorationResult, type ExplorationRound } from '@wombat/protocol/contracts';
import {blindOutcome,sameAssessment,summarizePairs,taskScore,type Sample} from '@wombat/evaluation';
import {InputPending} from '@wombat/runtime';
import { reservePair, settleBranch, reviewMinimum } from '../batch.js';
import {recheckPreference} from './preferences.js';
import { validationDecision, rankRevisions } from '../selection.js';
import { openExploration } from './exploration-record.js';

type Choice=ExplorationRound['candidates'][number];
type Ref=ExplorationResult['baseline'];
type Case=NonNullable<ValidationPlan['validation']>['cases'][number];
const invalid=()=>new CoreError('CHANGE_UNVERIFIED','The frozen validation set has no complete qualifying comparison.');

function pairs(plan:ValidationPlan) {
  return plan.validation!.cases.flatMap(item=>Array.from({length:item.repetitions},(_,i)=>({
    item,repetition:i+1,targeted:item.caseId===plan.fixture?.caseId && i===0,
  })));
}

function checkPair(plan:ValidationPlan,baseline:Ref,choice:Choice,item:Case,child:EvaluationPlan) {
  if (child.parentRun?.kind!=='exploration'||child.parentRun.id!==baseline.runId ||
      child.effort!==plan.effort || child.speed!==plan.speed || child.reviewerEffort!==plan.reviewerEffort || child.reviewerSpeed!==plan.reviewerSpeed ||
      child.project!==plan.project || child.agent!==plan.agent || child.model!==plan.model ||
      child.target!==plan.target || child.changeId!==choice.changeId || child.revision!==choice.revision ||
      child.assemblySha256!==plan.assemblySha256 || child.agentVersion!==plan.agentVersion ||
      child.reviewerAgent!==plan.reviewerAgent || child.reviewerBinding!==plan.reviewerBinding ||
      child.isolation!==plan.isolation || child.reviewerModel!==plan.reviewerModel ||
      child.effectiveScope!==plan.effectiveScope || child.trialTimeoutMs!==plan.trialTimeoutMs ||
      child.fixture?.caseId!==item.caseId || child.fixture.revision!==item.revision) throw invalid();
}

// Reconstruct every required pair from its original sealed assessments. The
// summary on a proposal is presentation data, never authority to write a file.
function summarize(assets:Cases, evaluation: EvaluationEvidence, plan:ValidationPlan,baseline:Ref,choice:Choice) {
  const seen=new Set<string>();
  const rows:Sample[]=pairs(plan).map(({item,repetition,targeted})=>{
    const row={...item,repetition,metric:'task_pass' as const};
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
      return {...row,...(child.blind?{preference:blindOutcome(run.blind)}:{}),before:taskScore(base),after:taskScore(trial),failure:trial.criteria.some(c=>c.status==='fail'),
        regression:run.comparisons.some(c=>c.outcome==='regressed'),
        gap:run.comparisons.some(c=>c.outcome==='unconfirmed')?'UNCONFIRMED_CRITERION':undefined};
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

// Recheck a finished recommendation without mutating the original decision
// or giving an unfinished attempt a chance to enter the selection.
export function reviewedExploration(transaction:ImprovementStorage,assets:Cases, evaluation: EvaluationEvidence, report:ExplorationResult) {
  if (report.status!=='stopped') return report;
  const rounds=report.rounds.filter(r=>r.selection);
  const last=rounds.at(-1)?.selection;
  if (!last?.eligible.length) return report;
  const {baseline}=report;
  const base=evaluation.readPlan(baseline.evaluationId);
  const plan={...base,validation:readImprovement(transaction,base).validation};
  const approved=rounds.flatMap(r=>r.candidates).filter(choice=>choice.verification &&
    last.eligible.some(ref=>sameAssessment(ref,choice.verification)));
  const rank=rankRevisions(baseline,last.previous,approved,choice=>{
    try {
      evaluation.requireVerifiedChange(choice.verification!,{changeId:choice.changeId,revision:choice.revision,project:plan.project,baseline});
      verifyCoverage(assets, evaluation, plan,baseline,choice);
    } catch (error) {
      if (!(error instanceof CoreError)) throw error;
      return error.code;
    }
  },plan.validation?.priority);
  const recheck=recheckPreference(plan,rank,evaluation,rounds.flatMap(r=>r.comparisons??[]));
  if (!recheck.excluded.length && sameAssessment(report.current,recheck.selected)) return report;
  return {...report,current:recheck.selected,recheck};
}

export function requireQualifiedChange(transaction: ImprovementStorage, evaluation: EvaluationEvidence, assets:Cases, ref:Ref,change:Parameters<EvaluationEvidence['requireVerifiedChange']>[1]) {
  const child=evaluation.requireVerifiedChange(ref,change);
  if (!change.baseline) return child;
  const base=evaluation.readPlan(change.baseline.evaluationId);
  if (base.contextSha256) {
    const plan={...base,validation:readImprovement(transaction,base).validation};
    const {report}=openExploration(transaction, evaluation, change.baseline);
    const choice=report.rounds.flatMap(round=>round.candidates).find(c=>c.changeId===change.changeId &&
      c.revision===change.revision && c.eligible && sameAssessment(c.verification,ref));
    if (!choice || !report.rounds.some(round=>round.selection?.eligible.some(row=>sameAssessment(row,ref)))) throw invalid();
    verifyCoverage(assets, evaluation, plan,change.baseline,choice);
  }
  return child;
}

type Context={
  inspectCandidate?:import('./plan-exploration.js').ImprovementContext['inspectCandidate'];
  plan:ValidationPlan;report:ExplorationResult;ports:ImprovementContext;evaluate:EvaluateTask;
  checkpoint():void;check():void;signal:AbortSignal;
};

// The targeted comparison is the first pair, already paid by the caller.
// Finish required pairs before observations. References survive a process exit.
export async function validateChoices(assets:Cases, evaluation: EvaluationReader, ctx:Context,choices:Choice[]) {
  const {plan,report,ports,evaluate,checkpoint,check,signal}=ctx;
  const {baseline}=report;
  if (!plan.validation) return;
  const primary=plan.validation.cases.find(item=>item.caseId===plan.fixture?.caseId);
  const reserve=()=>reviewMinimum(report,plan,report.rounds.at(-1),
    choices.filter(c=>c.eligible || c.reason==='PENDING_VALIDATION').length,primary?.repetitions??1);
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
    const scoped={...ports.trial,...evidence,fixture};
    if (!sample) {
      if (report.sessions>=report.budget.maxSessions) continue;
      // Later candidates may reuse this exact repetition's baseline, never
      // the result of another repetition or a different Case revision.
      const prior=report.rounds.flatMap(r=>r.candidates).flatMap(c=>c.samples??[])
        .find(s=>s.caseId===caseId&&s.repetition===repetition&&s.verification);
      const reused=prior?.verification && evaluation.trialEvidence(prior.verification).run.baseline;
      const operationId=fingerprint({proposal:choice.proposalId,caseId,repetition});
      const {plan:child}=await evaluate({action:'evaluation_plan',operationId,inspection:plan.inspection?.reference,agent:plan.agent,model:plan.model,...settings(plan),reviewerAgent:plan.reviewerAgent,reviewerEffort:plan.reviewerEffort,reviewerSpeed:plan.reviewerSpeed,
        changeId:choice.changeId,revision:choice.revision,baseline:reused,trialTimeoutMs:plan.trialTimeoutMs,
        ...(caseId===plan.fixture?.caseId?{lessons:plan.lessons,taskKey:plan.taskKey}:{}),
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
      if (!reservePair(report,allocation,child.maxSessions,reserve()) || !run && allocation.allocated<minimum) {
        allocation.closed=true;
        sample.reason='SESSION_LIMIT';
        checkpoint();
        continue;
      }
      checkpoint();
      const request=run?{action:'evaluation_resume' as const,evaluationId,runId:run.runId,requestId:'resume-'+run.segmentId}:
        {action:'evaluation_run' as const,evaluationId,requestId:choice.proposalId};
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
    if (choice.reason!=='PENDING_VALIDATION') continue;
    choice.summary=summarize(assets, evaluation, plan,baseline,choice);
    choice.reason=validationDecision(choice.summary);
    choice.eligible=choice.reason==='improved';
    checkpoint();
  }
}
