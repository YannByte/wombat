import type {ExplorationResult} from '@wombat/protocol/contracts';
import type { EvaluationService } from './service.js';
import type {EvaluationOptions,EvaluationPorts} from './services/task-plan.js';

type Action = EvaluationService['evaluationAction'];

// Callers can request a frozen evaluation. Only Evaluation can dispatch a trial or judge its output.
export function evaluationClient(service: EvaluationService, providers: EvaluationPorts) {
  const bind=({checkProof,prerequisiteGap,reuseBaseline,reviewPlanId,probeOnly,contextSha256,timeLimitMs,reviews,sessionAllowance,checkCancellation,parentRun,reserveSession,reviewerModel,fixture,edit,step}:EvaluationOptions):EvaluationPorts=>({
    ...providers,
    checkProof,prerequisiteGap,reuseBaseline,reviewPlanId,probeOnly,contextSha256,timeLimitMs,reviews,sessionAllowance,checkCancellation,
    parentRun,reserveSession,reviewerModel,fixture,edit,step,
  });
  const {reviewEvidence, readPlan, taskInputs, baselineUsage, childSessions, trialEvidence, referencedBaseline, requireVerifiedChange} = service;
  return {
    assemblySha256:providers.assemblySha256,
    probeEvidence:service.probeEvidence,readDeliveryComparison:service.readDeliveryComparison,reviewEvidence, readPlan, taskInputs, baselineUsage, childSessions, trialEvidence, referencedBaseline, requireVerifiedChange,
    compareDeliveries(baseline:ExplorationResult['baseline'],pool:Parameters<EvaluationService['compareDeliveries']>[1],
        attempts:Parameters<EvaluationService['compareDeliveries']>[2],context:EvaluationOptions,signal:AbortSignal,checks?:string,instructions?:(poolSize:number)=>string) {
      return service.compareDeliveries(baseline,pool,attempts,bind(context),signal,checks,instructions);
    },
    verifyWorkspace(id:string, context: EvaluationOptions) {
      return service.verifyWorkspace(id,bind(context));
    },
    async verifyAgent(plan: Parameters<EvaluationService['verifyAgent']>[0], context: EvaluationOptions, signal?: AbortSignal) {
      await service.verifyAgent(plan, bind(context), signal);
    },
    evaluationAction(request: Parameters<Action>[0], context: EvaluationOptions, signal?: AbortSignal) {
      return service.evaluationAction(request, bind(context), signal);
    },
  };
}

export type EvaluationClient = ReturnType<typeof evaluationClient>;
export type EvaluateTask = EvaluationClient['evaluationAction'];
