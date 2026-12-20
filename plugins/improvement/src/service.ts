import type {ImprovementStorage} from './storage.js';
import {readImprovement} from './services/improvement-plan.js';
import {planImprovement} from './services/planning.js';
import { explore, explorationState } from './services/exploration.js';
import { CoreError } from '@wombat/protocol/contracts';
import {reflectionReader} from './services/lesson-evidence.js';
import { reflect, reflectionBaseline, reviewReflection } from './services/reflection.js';
import { openExploration } from './services/exploration-record.js';
import type {ImprovementPorts} from './services/plan-exploration.js';
import type {Command, EvaluationResult} from '@wombat/protocol/contracts';
import type { EvaluationClient } from '@wombat/evaluation';

export type EvaluationReader=Pick<EvaluationClient,
  'compareDeliveries'|'probeEvidence'|'readDeliveryComparison'|'reviewEvidence'|'verifyAgent'|'verifyWorkspace'|'taskInputs'|'readPlan'|'baselineUsage'|'childSessions'|'trialEvidence'|'referencedBaseline'|'requireVerifiedChange'>;

export type EvaluationEvidence=Pick<EvaluationReader,'probeEvidence'|'readDeliveryComparison'|'readPlan'|'baselineUsage'|'childSessions'|'trialEvidence'|'requireVerifiedChange'|'reviewEvidence'>;

export function improvementEvidence(transaction:ImprovementStorage,evaluation:EvaluationEvidence) {
  return {
    reflect:reflect.bind(null,transaction,evaluation),
    state:explorationState.bind(null,transaction,evaluation),
    reflectionBaseline:reflectionBaseline.bind(null,evaluation),
    binding(id:string) {
      const {method,budget}=readImprovement(transaction,evaluation.readPlan(id));
      return {method,budget};
    },
    requireQualifiedChange(ref:Parameters<EvaluationEvidence['requireVerifiedChange']>[0],
        change:Parameters<EvaluationEvidence['requireVerifiedChange']>[1]) {
      if (change.baseline) {
        const {report}=openExploration(transaction,evaluation,change.baseline);
        const revision=report.selection?.revision;
        if (report.status!=='stopped' || report.decision==='select' &&
            (report.reason!=='DELIVERY_SELECTED' || revision?.changeId!==change.changeId || revision.revision!==change.revision))
          throw new CoreError('CHANGE_UNVERIFIED','Select the revision of a completed delivery.');
      }
      return evaluation.requireVerifiedChange(ref,change);
    },
    reviewReflection:reviewReflection.bind(null,transaction),
    lessonReflections:reflectionReader(transaction),
  };
}


export function createImprovementService(transaction: ImprovementStorage, evaluation: EvaluationReader & Pick<EvaluationClient,'evaluationAction'>) {
  return {
    plan(request:Extract<Command,{action:'improvement_plan'}>,context:ImprovementPorts,signal:AbortSignal):Promise<EvaluationResult> {
      return planImprovement(transaction,request,context,signal,evaluation.evaluationAction);
    },
    explore: explore.bind(null, transaction, evaluation),
    ...improvementEvidence(transaction,evaluation),
  };
}

export type ImprovementService=ReturnType<typeof createImprovementService>;
