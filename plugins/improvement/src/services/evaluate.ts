import {CoreError,type EvaluationRun,type ExplorationRound} from '@wombat/protocol/contracts';
import {InputPending} from '@wombat/runtime';
import {compareContenders} from './preferences.js';
import {eligibility,rankRevisions} from '../selection.js';
import {settleBranch} from '../batch.js';
import {validateChoices, verifyCoverage} from './validation.js';
import {archivedContent,parentOf,type Choice,type ExecutionContext,type Tested} from './round.js';

export function assess(input:ExecutionContext) {
  const plan={...input.plan,validation:input.validation};
  const {report,ports,evaluation,checkpoint,signal,cancellation,check,evaluateTask,pendingReview,progress}=input;
  const {baseline}=report;
  const verifyPrior = (choice: Choice) => {
    evaluation.requireVerifiedChange(choice.verification!, {...parentOf(choice),project:plan.project,baseline});
    verifyCoverage(ports.assets, evaluation, plan,baseline,choice);
  };
  const select=async (round:ExplorationRound)=>{
    if (round.selection) return;
    const prior=report.rounds.filter(item=>item.selection||item===round).flatMap(item=>item.candidates);
    const rank=rankRevisions(baseline,report.current,prior,choice=>{
      try { verifyPrior(choice); }
      catch (error) {
        if (!(error instanceof CoreError)) throw error;
        if (!round.gaps.includes(error.code)) round.gaps.push(error.code);
        return error.code;
      }
    },plan.validation?.priority);
    const selection=await compareContenders(input,plan,round,rank);
    if (signal.aborted) return;
    round.selection=selection;
    report.current=selection.selected;
    checkpoint();
  };
  const recordOutcome=(choice:Choice,run:EvaluationRun)=>{
    const cancelled=(cancellation.aborted||run.reason==='PAUSED'||run.runState?.reason==='yielded'||run.reason==='STEP_BUDGET_TOO_SMALL')&&!!run.recoverable;
    settleBranch(report,choice,run.sessions,!cancelled&&run.status!=='awaiting_review');
    if (cancelled) {checkpoint();return;}
    if (run.status==='awaiting_review') {
      pendingReview();
      checkpoint();
      throw new InputPending();
    }
    progress?.('evaluate '+choice.proposalId);
    choice.verification = run.candidate;
    choice.reason = eligibility(run);
    if (choice.reason === 'improved') {
      evaluation.requireVerifiedChange(choice.verification!,{...parentOf(choice),project:plan.project,baseline});
      if (plan.validation) choice.reason='PENDING_VALIDATION';
      else choice.eligible=true;
    }
    checkpoint();
  };

  async function evaluate(round:ExplorationRound) {
    if (plan.validation && !signal.aborted) {
      try {
        await validateChoices(ports.assets,evaluation,{plan,report,ports,inspectCandidate:input.inspectCandidate,evaluate:evaluateTask,checkpoint,check,signal},round.candidates);
      } catch (error) {
        if (error instanceof InputPending) pendingReview();
        throw error;
      }
    }
    if (signal.aborted) return [];
    await select(round);
    if (signal.aborted) return [];
    const tested:Tested[]=[];
    for (const choice of round.candidates) {
      if (!choice.verification) continue;
      const {run}=evaluation.trialEvidence(choice.verification);
      if (run.status==='completed'&&run.comparisons.length===plan.criteria.length&&
        run.comparisons.every(item=>item.outcome!=='unconfirmed'))
        tested.push({choice,run,content:archivedContent(ports.archivedRevision,plan,choice)});
    }
    return tested;
  }
  return {verifyPrior,recordOutcome,evaluate};
}
