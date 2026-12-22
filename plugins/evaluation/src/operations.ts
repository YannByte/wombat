import {evaluationClient} from './client.js';
import type {WorkspaceService,StaticWorkspaceAgent,Agent} from '@wombat/workspace';

import type {EvaluationPorts} from './services/task-plan.js';
import {createEvaluationService,type EvaluationEvidence} from './service.js';
import type {ScoringPorts} from './ports/scorer.js';
import type {EvaluationStorage} from './storage.js';
import { operation, type ScopeProvider, type RunContext } from '@wombat/runtime';
import { CoreError, type SkillEvaluation, type SuiteResult, type EvaluationResult, type Command } from './contracts.js';

export const evaluationOperations = {
  skill_evaluate: operation('confirm','skill.evaluate', 'Verify discovery and activation', 'skill_evaluate', 'SkillEvaluation', 'read', 'model', 'execute'),
  evaluation_plan: operation('direct','evaluation.plan', 'Freeze a task comparison', 'evaluation_plan', 'EvaluationResult', 'read'),
  evaluation_run: operation('confirm','evaluation.run', 'Run a frozen plan', 'evaluation_run', 'EvaluationResult', 'model', 'execute'),
  evaluation_resume: operation('confirm','evaluation.resume', 'Continue a paused evaluation', 'evaluation_resume', 'EvaluationResult', 'model', 'execute'),
  evaluation_rerun: operation('confirm','evaluation.rerun', 'Start another run of the same plan', 'evaluation_rerun', 'EvaluationResult', 'model', 'execute'),
  evaluation_assessment: operation('direct','evaluation.assessment','Read an exact assessment','evaluation_assessment','AssessmentResult','read'),
  evaluation_rescore: operation('confirm','evaluation.rescore','Reassess archived evidence without executing the task','evaluation_rescore','AssessmentResult','read','model'),
  evaluation_pause: operation('confirm','evaluation.pause','Pause after the current step of the active evaluation segment','evaluation_pause','EvaluationResult','execute'),
  evaluation_cancel: operation('confirm','evaluation.cancel','Cancel the active evaluation segment','evaluation_cancel','EvaluationResult','execute'),
  evaluation_stop: operation('confirm','evaluation.stop','End the selected evaluation segment','evaluation_stop','EvaluationResult','execute'),
  evaluation_status: operation('direct','evaluation.status', 'Inspect evaluation progress', 'evaluation_status', 'EvaluationResult', 'read'),
  suite_plan: operation('direct','suite.plan', 'Preview a regression suite', 'suite_plan', 'SuiteResult', 'read'),
  suite_run: operation('confirm','suite.run', 'Run a frozen suite', 'suite_run', 'SuiteResult', 'model', 'execute'),
  suite_resume: operation('confirm','suite.resume', 'Continue a regression suite', 'suite_resume', 'SuiteResult', 'model', 'execute'),
  suite_pause: operation('confirm','suite.pause','Pause after the current step of the active suite segment','suite_pause','SuiteResult','execute'),
  suite_cancel: operation('confirm','suite.cancel','Cancel the active suite segment','suite_cancel','SuiteResult','execute'),
  suite_stop: operation('confirm','suite.stop','End the selected suite segment','suite_stop','SuiteResult','execute'),
  suite_summarize:operation('direct','suite.summarize','Recompute a comparison from verified pairs','suite_summarize','SuiteResult','read'),
  suite_status: operation('direct','suite.status', 'Inspect suite progress', 'suite_status', 'SuiteResult', 'read'),
};
export type EvaluationRequest = Extract<Command, {action: keyof typeof evaluationOperations}>;

type WorkspaceReader=Pick<WorkspaceService,'assets'|'candidateForEvaluation'|'archivedRevision'|'lessonRequirements'|'prepareLessons'>;
export type Execution={environment?:EvaluationPorts['environment'];openSkill?:import('./trial/skill-port.js').SkillProbeFactory;task:EvaluationPorts['agent'];role?:EvaluationPorts['role'];execute?:EvaluationPorts['execute'];skill(agent:Agent):boolean};

export type PrepareLessons=(workspace:WorkspaceReader,evaluation:Pick<EvaluationEvidence,'trialEvidence'|'lessonTrials'>)=>EvaluationPorts['lessons'];

export function evaluationOperationsFor(workspace:{service:WorkspaceReader;agent:StaticWorkspaceAgent},
  execution:Execution,method:EvaluationPorts['evaluator'],scorer:ScoringPorts,storage:EvaluationStorage,scopeFor:ScopeProvider,
  prepareLessons:PrepareLessons,signal:AbortSignal,fingerprint:string,
  bindings:Pick<EvaluationPorts,'scoring'|'plannedAssembly'|'lessonBinding'|'methodSha256'|'interactionSha256'>) {
  const service=createEvaluationService(storage);
  const {evaluateSkill,suiteAction,evaluationAction}=service;
  const evidence={trialEvidence:service.trialEvidence,lessonTrials:service.lessonTrials};
  const ports = { ...bindings,probe:storage.files.probe, assets:workspace.service.assets, staticAgent:workspace.agent,
    environment:execution.environment,execute:execution.execute, evaluator:method,scorer, candidate: workspace.service.candidateForEvaluation,
    lessons: prepareLessons(workspace.service,evidence),
    agent: execution.task,role:execution.role,assemblySha256:fingerprint };
  return {
    client:evaluationClient(service,ports),evidence,fingerprint,
    async invoke(request: Exclude<EvaluationRequest,{action:'evaluation_assessment'|'evaluation_rescore'|'suite_summarize'}>, query: Pick<RunContext,'progress'|'step'>,checkProof?:EvaluationPorts['checkProof']): Promise<SkillEvaluation|SuiteResult|EvaluationResult> {
      const authorized={...ports,checkProof,step:query.step,authorize:scopeFor(evaluationOperations[request.action],fingerprint,{
        continues:request.action==='evaluation_resume'?[evaluationOperations.evaluation_run,evaluationOperations.evaluation_rerun]:
          request.action==='suite_resume'?[evaluationOperations.suite_run]:undefined,
      })};
      switch (request.action) {
        case 'skill_evaluate':
          if (!execution.openSkill) throw new CoreError('CAPABILITY_UNAVAILABLE','Missing Skill probe.');
          return evaluateSkill(request,
          ports.candidate(request.changeId, request.revision, true), workspace.agent,
          execution.openSkill,execution.skill(request.agent), signal,false,undefined,authorized.authorize);
        case 'suite_plan': case 'suite_status': case 'suite_pause': case 'suite_cancel': case 'suite_stop': case 'suite_run': case 'suite_resume':
          return suiteAction(request, {...authorized,staticAgent:workspace.agent,skill:execution.skill,openSkill:execution.openSkill}, signal, query.progress);
        case 'evaluation_plan': case 'evaluation_run': case 'evaluation_resume': case 'evaluation_rerun': case 'evaluation_status': case 'evaluation_pause': case 'evaluation_cancel': case 'evaluation_stop':
          return evaluationAction(request, authorized, signal);
      }
    },
  };
}
