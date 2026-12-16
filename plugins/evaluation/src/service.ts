import {reviewSuite} from './services/suite-review.js';
import {lessonTrials} from './services/lesson-evidence.js';
import type {EvaluationStorage} from './storage.js';
import {compareDeliveries,readDeliveryComparison} from './services/delivery.js';
import { reviewEvidence } from './services/review-files.js';
import { reviewText } from './services/task-files.js';
import { verifyWorkspace, verifyAgent } from './services/task-plan.js';
import { probeEvidence,trialEvidence } from './services/evidence.js';
import { evaluateSkill } from './services/skill.js';
import { evaluationAction, requireVerifiedChange } from './services/task-run.js';
import { openSuite } from './services/suite-record.js';
import {sameAssessment} from './services/assessment.js';
import {invalid,replan,result,type TrialReference,readEvaluation} from './services/records.js';
import { referencedBaseline } from './services/task-plan.js';
import { skillRecord, verifiedCaseSource } from './services/case-source.js';
import { suiteAction } from './services/suites.js';

export function evaluationEvidence(transaction:EvaluationStorage) {
  return {
    readDeliveryComparison:readDeliveryComparison.bind(null,transaction),
    reviewEvidence:reviewEvidence.bind(null,transaction.files),
    reviewText: reviewText.bind(null, transaction.files),
    reviewSuite:reviewSuite.bind(null,transaction),
    openSuite: openSuite.bind(null, transaction),
    readPlan(id:string) { return readEvaluation(transaction,id).plan; },
    readRun(id:string,runId?:string) {
      const {plan,runs}=readEvaluation(transaction,id);
      return result(plan,runId===undefined?runs.at(-1):runs.find(run=>run.runId===runId));
    },
    baselineUsage(ref:TrialReference) {
      const {plan,runs}=readEvaluation(transaction,ref.evaluationId);
      const run=runs.find(item=>item.runId===ref.runId);
      if (run?.status!=='completed'||!sameAssessment(run.baseline,ref))
        throw invalid('Select a completed baseline with a frozen exploration budget.');
      return {plan,sessions:run.sessions,elapsedMs:run.elapsedMs};
    },
    childSessions(id:string,expected:{project:string;parentRunId:string} &
        ({control:true}|({changeId:string;revision:string} & ({caseId:string}|{baseline:TrialReference}))) ) {
      const {plan,runs}=readEvaluation(transaction,id);
      if (plan.parentRun?.kind!=='exploration'||plan.parentRun.id!==expected.parentRunId||
          plan.project!==expected.project||
          ('control' in expected ? plan.mode!=='baseline' || !plan.probeOnly : plan.changeId!==expected.changeId||plan.revision!==expected.revision||
          ('caseId' in expected ? plan.fixture?.caseId!==expected.caseId : !sameAssessment(plan.baseline,expected.baseline)))||
          runs.length>1) throw replan();
      return runs[0]?.sessions??0;
    },
    requireVerifiedChange: requireVerifiedChange.bind(null, transaction),
    skillRecord: skillRecord.bind(null, transaction),
    lessonTrials:lessonTrials.bind(null,transaction),
    probeEvidence:probeEvidence.bind(null,transaction),
    trialEvidence: trialEvidence.bind(null, transaction),
    verifiedCaseSource: verifiedCaseSource.bind(null, transaction),
  };
}

export function createEvaluationService(transaction: EvaluationStorage) {
  return {
    ...evaluationEvidence(transaction),
    compareDeliveries:compareDeliveries.bind(null,transaction),
    taskInputs(id:string) {
      const {request:{prompt,source,userFiles,criteria}}=readEvaluation(transaction,id);
      return {prompt,source,userFiles,criteria};
    },
    verifyWorkspace(id:string,ports:Parameters<typeof verifyWorkspace>[2]) {
      return verifyWorkspace(transaction.files,readEvaluation(transaction,id),ports).candidate.baseline;
    },
    verifyAgent,
    evaluateSkill: evaluateSkill.bind(null, transaction),
    evaluationAction: evaluationAction.bind(null, transaction),
    referencedBaseline: referencedBaseline.bind(null, transaction),
    suiteAction: suiteAction.bind(null, transaction),
  };
}

export type EvaluationEvidence=ReturnType<typeof evaluationEvidence>;
export type EvaluationService=ReturnType<typeof createEvaluationService>;
