import {taskResult} from './services/lifecycle.js';
import {sessionSource} from './services/advice.js';
import type {ImprovementService} from './service.js';
import type {WorkspaceService,LessonResolver,StaticWorkspaceAgent} from '@wombat/workspace';
import type {EvaluationClient} from '@wombat/evaluation';
import { operation, type Effect, type ReadAgent,type ScopeProvider, type RunContext } from '@wombat/runtime';
import { type ImprovementResult, type EvaluationResult, type ExplorationResult, type Command } from './contracts.js';
import type {Improver} from './improver.js';

export const repairEffects = ['read','asset'] as const;
function improvementEffects(input:object):readonly Effect[] {
  if ('proposal' in input) return (input as {proposal:{improverSource:string}}).proposal.improverSource==='current'?repairEffects:['read','asset','model'];
  return 'checkId' in input?repairEffects:['read','asset','model','execute'];
}

export const improvementOperations = {
  improvement_status: operation('direct','improvement.status','Read an exploration by ID','improvement_status','ImprovementResult','read'),
  improvement_stop: operation('confirm','improvement.stop','End a selected exploration','improvement_stop','ImprovementResult','execute'),
  improvement_plan: operation('scoped','improvement.plan','Freeze the goal and budget for an improvement','improvement_plan','EvaluationResult','read'),
  improvement_start: {...operation('scoped','improvement.start', 'Start a scoped improvement', 'improvement_start', 'ImprovementResult', 'read', 'model', 'execute','asset'),effectsFor:improvementEffects},
  exploration_submit: operation('scoped','exploration.submit','Submit advice for the pending role','exploration_submit','ExplorationResult','read','model','execute','asset'),
  exploration_pause: operation('confirm','exploration.pause','Pause after the current step of the active exploration segment','exploration_pause','ExplorationResult','execute'),
  exploration_cancel: operation('confirm','exploration.cancel','Cancel the active exploration segment','exploration_cancel','ExplorationResult','execute'),
  exploration_stop: operation('confirm','exploration.stop','End the selected exploration segment','exploration_stop','ExplorationResult','execute'),
  improvement_resume: {...operation('scoped','improvement.resume','Continue the selected paused segment','improvement_resume','ImprovementResult','read','model','execute','asset'),effectsFor:improvementEffects},
  exploration_status: operation('direct','exploration.status', 'Inspect an exploration', 'exploration_status', 'ExplorationResult', 'read'),
  reflection: {...operation('scoped','reflection.create', 'Reflect on a comparison', 'reflection', 'ReflectionResult', 'read', 'model'),effectsFor:(input:object):readonly Effect[]=>'suggestion' in input||'handoff' in input?['read']:['read','model']},
  reflection_review: operation('direct','reflection.review', 'Review a saved reflection', 'reflection_review', 'ReflectionResult', 'read'),
};
export type ImprovementCommand = Extract<Command, {action: keyof typeof improvementOperations}>;
export type Proposal=Extract<Command,{action:'improvement_start';proposal:object}>['proposal'];
export type ResumeCommand=Extract<Command,{action:'improvement_resume'}> &
  (Exclude<ImprovementResult['source'],{proposalId:string}>|{proposal:Proposal});
export type TaskRequest=Exclude<ImprovementCommand,{proposal:object}|{checkId:string}|{action:'improvement_status'|'improvement_stop'|'improvement_resume'}>
  | Extract<ResumeCommand,{baseline:object}>;

export function improvementOperationsFor(workspace:Pick<WorkspaceService,'proposeExploration'|'assets'|'candidateForEvaluation'|'archivedRevision'>,
  layout:Pick<StaticWorkspaceAgent,'instructionTarget'|'surface'|'directories'>,lessons:LessonResolver,
  evaluation:EvaluationClient,method:Improver,{explore,plan}:Pick<ImprovementService,'plan'|'explore'>,
  scopeFor:ScopeProvider,signal:AbortSignal,fingerprint:string,readAgent:ReadAgent|undefined,advice:import('./services/advice.js').AdvicePorts) {
  const {evaluationAction:evaluateTask}=evaluation;
  return {
    async invoke(request: Exclude<TaskRequest,{action:'reflection'|'reflection_review'}>, query: Pick<RunContext,'progress'|'step'>,
      evidence:Pick<import('@wombat/evaluation').EvaluationOptions,'checkProof'> & Pick<import('./services/plan-exploration.js').ImprovementPorts,'inspectCandidate'|'issueEvidence'|'findingForProposal'|'recheckFinding'>={}): Promise<EvaluationResult|ExplorationResult|ImprovementResult> {
      const {checkProof,...staticCheck}=evidence;
      const ports={assets:workspace.assets,candidateForEvaluation:workspace.candidateForEvaluation,archivedRevision:workspace.archivedRevision,layout,lessons,
        assemblySha256:evaluation.assemblySha256,...staticCheck,readAgent,trial:{checkProof,step:query.step},
        method,advice,improvementSha256:fingerprint,authorize:scopeFor(improvementOperations[request.action],fingerprint,{
          continues:request.action==='improvement_resume'||request.action==='exploration_submit'
            ?[improvementOperations.improvement_start]:undefined,
        })};
      switch (request.action) {
        case 'improvement_plan': return plan(request,ports,signal);
        case 'improvement_start': case 'exploration_status': case 'exploration_pause': case 'exploration_cancel': case 'exploration_stop': case 'improvement_resume': case 'exploration_submit':
          const result=await explore(request,ports,{registerRevision:workspace.proposeExploration,
            evaluateTask},signal,query.progress);
          return request.action==='improvement_start'||request.action==='improvement_resume'
            ?taskResult(evaluation.readPlan(request.planId??request.baseline.evaluationId).project,result):result;
      }
    },
  };
}

export function sessionNeeds(sessions:readonly NonNullable<ExplorationResult['handoff']>['role'][],request:Proposal|Extract<ImprovementCommand,{action:'improvement_plan'}>|import('./services/improvement-plan.js').ImprovementPlan['budget']) {
  const plan='exploration' in request?request.exploration:request;
  const sources=sessions.map(role=>sessionSource(plan,role));
  return {choice:{agent:plan.improverAgent,model:plan.improverModel,effort:plan.improverEffort,speed:plan.improverSpeed},isolated:sources.includes('isolated'),issue:plan.issue,findings:plan.findings,
    handoff:sources.includes('current')};
}
