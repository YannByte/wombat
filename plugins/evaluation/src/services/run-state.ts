import {runStatus} from './run-control.js';
import {stampRun} from '@wombat/runtime';
import type {EvaluationPlan,EvaluationRun,SuiteResult} from '../contracts.js';

const limits=['TIME_LIMIT','SESSION_LIMIT','EVALUATION_TIMEOUT'];
export function stampEvaluation(plan:EvaluationPlan,run:EvaluationRun) {
  stampRun(run,runStatus(run,limits),run.runId,plan,{timeoutMs:plan.runTimeoutMs,
    maxSessions:plan.maxSessions},[],plan.parentRun);
}
export function stampSuite(s:SuiteResult) {
  const {project,assemblySha256,models,agent,suite,changeId,revision,maxSessions,timeoutMs}=s;
  const cases=s.rows.map(row=>[row.caseId,row.revision,row.scopeSha256,row.repetition,row.repetitions,row.threshold,row.purpose,row.metric]);
  stampRun(s,runStatus(s,limits),s.suiteRunId,{project,assemblySha256,models,agent,suite,changeId,revision,cases,trialTimeoutMs:s.trialTimeoutMs,
    method:s.methodSha256,interaction:s.interactionSha256,reduction:s.reduction,source:s.sourceSuiteRunId,
    effort:s.effort,speed:s.speed,reviewerAgent:s.reviewerAgent,reviewerModel:s.reviewerModel,reviewerEffort:s.reviewerEffort,reviewerSpeed:s.reviewerSpeed},
    {maxSessions,timeoutMs},s.rows.flatMap(row=>row.children??[]));
}
