import type {ImprovementService} from './service.js';
import type {Proposer} from './services/advice.js';
import type {WorkspaceService,LessonResolver,StaticWorkspaceAgent} from '@wombat/workspace';
import type {EvaluationClient} from '@wombat/evaluation';
import { operation, type ReadAgent,type ApprovalProvider, type RunContext } from '@wombat/runtime';
import { type EvaluationResult, type ExplorationResult, type Command } from '@wombat/protocol/contracts';
import type { Strategy } from './strategy.js';

export const improvementOperations = {
  improvement_plan: operation('improvement.plan','Freeze the goal and budget for an improvement','improvement_plan','EvaluationResult','read'),
  exploration_run: operation('exploration.run', 'Explore revisions against a baseline', 'exploration_run', 'ExplorationResult', 'read', 'model', 'execute'),
  exploration_submit: operation('exploration.submit','Submit advice for the pending role','exploration_submit','ExplorationResult','read','model','execute'),
  exploration_pause: operation('exploration.pause','Pause after the current step of the active exploration segment','exploration_pause','ExplorationResult','execute'),
  exploration_cancel: operation('exploration.cancel','Cancel the active exploration segment','exploration_cancel','ExplorationResult','execute'),
  exploration_stop: operation('exploration.stop','End the selected exploration segment','exploration_stop','ExplorationResult','execute'),
  exploration_resume: operation('exploration.resume','Continue the selected paused segment','exploration_resume','ExplorationResult','model','execute'),
  exploration_status: operation('exploration.status', 'Inspect an exploration', 'exploration_status', 'ExplorationResult', 'read'),
  reflection: operation('reflection.create', 'Reflect on a comparison', 'reflection', 'ReflectionResult', 'read', 'model'),
  reflection_review: operation('reflection.review', 'Review a saved reflection', 'reflection_review', 'ReflectionResult', 'read'),
};
export type ImprovementRequest = Extract<Command, {action: keyof typeof improvementOperations}>;

export function improvementOperationsFor(workspace:Pick<WorkspaceService,'proposeExploration'|'assets'|'candidateForEvaluation'|'archivedRevision'>,
  instructionTarget:StaticWorkspaceAgent['instructionTarget'],lessons:LessonResolver,
  evaluation:EvaluationClient,strategy:Strategy,proposer:Proposer,{explore,plan}:Pick<ImprovementService,'plan'|'explore'>,
  approvalFor:ApprovalProvider,signal:AbortSignal,fingerprint:string,readAgent:ReadAgent|undefined) {
  const {evaluationAction:evaluateTask}=evaluation;
  return {
    async invoke(request: Exclude<ImprovementRequest,{action:'reflection'|'reflection_review'}>, query: Pick<RunContext,'progress'|'step'>,
      evidence:Pick<import('@wombat/evaluation').EvaluationOptions,'inspectionProof'> & Pick<import('./services/plan-exploration.js').ImprovementContext,'inspectCandidate'|'findingForProposal'>={}): Promise<EvaluationResult|ExplorationResult> {
      const {inspectionProof,...inspection}=evidence;
      const ports={assets:workspace.assets,candidateForEvaluation:workspace.candidateForEvaluation,archivedRevision:workspace.archivedRevision,instructionTarget,lessons,
        assemblySha256:evaluation.assemblySha256,...inspection,readAgent,trial:{inspectionProof,step:query.step},
        improvementSha256:fingerprint,authorize:approvalFor(improvementOperations[request.action],fingerprint,{
          reusable:true,continues:request.action==='exploration_resume'||request.action==='exploration_submit'
            ?[improvementOperations.exploration_run]:undefined,
        })};
      switch (request.action) {
        case 'improvement_plan': return plan(request,ports,signal);
        case 'exploration_run': case 'exploration_status': case 'exploration_pause': case 'exploration_cancel': case 'exploration_stop': case 'exploration_resume': case 'exploration_submit':
          return explore(request,ports,{strategy,proposer,registerRevision:workspace.proposeExploration,
            evaluateTask},signal,query.progress);
      }
    },
  };
}

export function proposalNeeds(request:Extract<ImprovementRequest,{action:'improvement_plan'}>|import('./services/improvement-plan.js').ImprovementPlan['budget']) {
  const plan='exploration' in request?request.exploration:request;
  const parallel='directions' in plan && plan.directions.length>1;
  return {parallel,choice:{agent:plan.improverAgent,model:plan.improverModel,effort:plan.improverEffort,speed:plan.improverSpeed},isolated:plan.improverSource!=='current',findings:plan.findings,
    handoff:plan.improverSource==='current'||parallel && 'composerSource' in plan && plan.composerSource==='current'};
}
