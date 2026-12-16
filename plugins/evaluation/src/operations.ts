import {evaluationClient} from './client.js';
import type {WorkspaceService,StaticWorkspaceAgent,Agent} from '@wombat/workspace';

import type {EvaluationPorts} from './services/task-plan.js';
import {createEvaluationService,type EvaluationEvidence} from './service.js';
import type {Evaluator} from './ports/evaluator.js';
import type {EvaluationStorage} from './storage.js';
import { operation, type ApprovalProvider, type RunContext } from '@wombat/runtime';
import { type SkillEvaluation, type SuiteResult, type EvaluationResult, type Command } from '@wombat/protocol/contracts';

export const evaluationOperations = {
  skill_evaluate: operation('skill.evaluate', 'Verify discovery and activation', 'skill_evaluate', 'SkillEvaluation', 'read', 'model', 'execute'),
  evaluation_plan: operation('evaluation.plan', 'Freeze a task comparison', 'evaluation_plan', 'EvaluationResult', 'read'),
  evaluation_run: operation('evaluation.run', 'Run a frozen plan', 'evaluation_run', 'EvaluationResult', 'model', 'execute'),
  evaluation_resume: operation('evaluation.resume', 'Continue a paused evaluation', 'evaluation_resume', 'EvaluationResult', 'model', 'execute'),
  evaluation_rerun: operation('evaluation.rerun', 'Start another run of the same plan', 'evaluation_rerun', 'EvaluationResult', 'model', 'execute'),
  evaluation_assessment: operation('evaluation.assessment','Read an exact assessment','evaluation_assessment','AssessmentResult','read'),
  evaluation_rescore: operation('evaluation.rescore','Reassess archived evidence without executing the task','evaluation_rescore','AssessmentResult','read','model'),
  evaluation_pause: operation('evaluation.pause','Pause after the current step of the active evaluation segment','evaluation_pause','EvaluationResult','execute'),
  evaluation_cancel: operation('evaluation.cancel','Cancel the active evaluation segment','evaluation_cancel','EvaluationResult','execute'),
  evaluation_stop: operation('evaluation.stop','End the selected evaluation segment','evaluation_stop','EvaluationResult','execute'),
  evaluation_status: operation('evaluation.status', 'Inspect evaluation progress', 'evaluation_status', 'EvaluationResult', 'read'),
  suite_plan: operation('suite.plan', 'Preview a regression suite', 'suite_plan', 'SuiteResult', 'read'),
  suite_run: operation('suite.run', 'Run a frozen suite', 'suite_run', 'SuiteResult', 'model', 'execute'),
  suite_resume: operation('suite.resume', 'Continue a regression suite', 'suite_resume', 'SuiteResult', 'model', 'execute'),
  suite_pause: operation('suite.pause','Pause after the current step of the active suite segment','suite_pause','SuiteResult','execute'),
  suite_cancel: operation('suite.cancel','Cancel the active suite segment','suite_cancel','SuiteResult','execute'),
  suite_stop: operation('suite.stop','End the selected suite segment','suite_stop','SuiteResult','execute'),
  suite_status: operation('suite.status', 'Inspect suite progress', 'suite_status', 'SuiteResult', 'read'),
};
export type EvaluationRequest = Extract<Command, {action: keyof typeof evaluationOperations}>;

type WorkspaceReader=Pick<WorkspaceService,'assets'|'candidateForEvaluation'|'archivedRevision'|'lessonRequirements'|'prepareLessons'>;
export type Execution={openSkill:import('./ports/skill-executor.js').SkillExecutor;task:EvaluationPorts['agent'];role:EvaluationPorts['role'];execute:EvaluationPorts['execute'];skill(agent:Agent):boolean};

export type PrepareLessons=(workspace:WorkspaceReader,evaluation:Pick<EvaluationEvidence,'trialEvidence'|'lessonTrials'>)=>EvaluationPorts['lessons'];

export function evaluationOperationsFor(workspace:{service:WorkspaceReader;agent:StaticWorkspaceAgent},
  executor:Execution,evaluator:Evaluator,storage:EvaluationStorage,approvalFor:ApprovalProvider,
  prepareLessons:PrepareLessons,signal:AbortSignal,fingerprint:string,
  bindings:Pick<EvaluationPorts,'scoring'|'plannedAssembly'|'lessonBinding'>) {
  const service=createEvaluationService(storage);
  const {evaluateSkill,suiteAction,evaluationAction}=service;
  const evidence={trialEvidence:service.trialEvidence,lessonTrials:service.lessonTrials};
  const ports = { ...bindings,probe:storage.files.probe, assets:workspace.service.assets, staticAgent:workspace.agent,
    execute:executor.execute, evaluator, candidate: workspace.service.candidateForEvaluation,
    lessons: prepareLessons(workspace.service,evidence),
    agent: executor.task,role:executor.role,assemblySha256:fingerprint };
  return {
    client:evaluationClient(service,ports),evidence,fingerprint,
    async invoke(request: Exclude<EvaluationRequest,{action:'evaluation_assessment'|'evaluation_rescore'}>, query: Pick<RunContext,'progress'|'step'>,checkProof?:EvaluationPorts['checkProof']): Promise<SkillEvaluation|SuiteResult|EvaluationResult> {
      const authorized={...ports,checkProof,step:query.step,authorize:approvalFor(evaluationOperations[request.action],fingerprint,{
        reusable:['evaluation_run','evaluation_rerun','evaluation_resume','suite_run','suite_resume'].includes(request.action),
        continues:request.action==='evaluation_resume'?[evaluationOperations.evaluation_run,evaluationOperations.evaluation_rerun]:
          request.action==='suite_resume'?[evaluationOperations.suite_run]:undefined,
      })};
      switch (request.action) {
        case 'skill_evaluate': return evaluateSkill(request,
          ports.candidate(request.changeId, request.revision, true), workspace.agent,
          executor.openSkill,executor.skill(request.agent), signal,false,undefined,authorized.authorize);
        case 'suite_plan': case 'suite_status': case 'suite_pause': case 'suite_cancel': case 'suite_stop': case 'suite_run': case 'suite_resume':
          return suiteAction(request, {...authorized,staticAgent:workspace.agent,skill:executor.skill,openSkill:executor.openSkill}, signal, query.progress);
        case 'evaluation_plan': case 'evaluation_run': case 'evaluation_resume': case 'evaluation_rerun': case 'evaluation_status': case 'evaluation_pause': case 'evaluation_cancel': case 'evaluation_stop':
          return evaluationAction(request, authorized, signal);
      }
    },
  };
}
