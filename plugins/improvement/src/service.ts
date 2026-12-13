import type {ImprovementStorage} from './storage.js';
import {readImprovement} from './services/improvement-plan.js';
import {planImprovement} from './services/planning.js';
import { explore, explorationState } from './services/exploration.js';
import { requireQualifiedChange, reviewedExploration } from './services/validation.js';
import {reflectionReader} from './services/lesson-evidence.js';
import { reflect, reviewReflection } from './services/reflection.js';
import { openExploration } from './services/exploration-record.js';
import type {ImprovementContext} from './services/plan-exploration.js';
import type {Command, EvaluationResult} from '@wombat/protocol/contracts';
import type { EvaluationClient } from '@wombat/evaluation';

export type EvaluationReader=Pick<EvaluationClient,
  'readComparison'|'compareBlind'|'reviewEvidence'|'verifyAgent'|'verifyWorkspace'|'taskInputs'|'readPlan'|'baselineUsage'|'childSessions'|'trialEvidence'|'referencedBaseline'|'requireVerifiedChange'>;

export type EvaluationEvidence=Pick<EvaluationReader,'readPlan'|'baselineUsage'|'childSessions'|'trialEvidence'|'requireVerifiedChange'|'readComparison'|'reviewEvidence'>;

export function improvementEvidence(transaction:ImprovementStorage,evaluation:EvaluationEvidence,
  assets:import('@wombat/workspace').WorkspaceService['assets']) {
  return {
    reflect:reflect.bind(null,transaction,evaluation),
    state:explorationState.bind(null,transaction,evaluation,assets),
    budget(id:string) {
      return readImprovement(transaction,evaluation.readPlan(id)).budget;
    },
    requireQualifiedChange:requireQualifiedChange.bind(null,transaction,evaluation,assets),
    reviewedExploration:reviewedExploration.bind(null,transaction,assets,evaluation),
    openExploration:openExploration.bind(null,transaction,evaluation),
    reviewReflection:reviewReflection.bind(null,transaction),
    lessonReflections:reflectionReader(transaction),
  };
}


export function createImprovementService(transaction: ImprovementStorage, evaluation: EvaluationReader & Pick<EvaluationClient,'evaluationAction'>, assets:import('@wombat/workspace').WorkspaceService['assets']) {
  return {
    plan(request:Extract<Command,{action:'improvement_plan'}>,context:ImprovementContext,signal:AbortSignal):Promise<EvaluationResult> {
      return planImprovement(transaction,request,context,signal,evaluation.evaluationAction);
    },
    explore: explore.bind(null, transaction, evaluation),
    ...improvementEvidence(transaction,evaluation,assets),
  };
}

export type ImprovementService=ReturnType<typeof createImprovementService>;
