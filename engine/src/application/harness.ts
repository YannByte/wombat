import type { AgentRequest as Request } from '@wombat/protocol';
import { CoreError } from '@wombat/protocol';
import type { QueryOptions } from '../query-options.js';
import { archivedRevision, changeAction, proposeChange, proposeWorkspaceEdit, candidateForEvaluation } from '../domains/change/index.js';
import { lessonAction } from '../domains/lesson/index.js';
import { attribution, lessonPorts, prepareLessons, recheckLessons } from './lessons.js';
import {report} from './report.js';
import {agentAction} from './agent-loop.js';
import {suiteAction} from './suites.js';
import { explore } from './exploration.js';
import { caseAction,draftCase,reflect, reviewReflection, evaluateSkill, evaluationAction, requireVerifiedChange } from '../domains/evaluation/index.js';
import { checkWorkspace, supportsRepair } from '../domains/check/index.js';
import { skillEvaluationHosts, staticWorkspaceHost, taskEvaluationHosts } from '../hosts/index.js';

const checkPorts: Parameters<typeof checkWorkspace>[1] = {
  host: staticWorkspaceHost,
  createRepair: edit => proposeChange({ ...edit, origin: 'check' }).changeId,
};

const evaluationPorts = {
  candidate: candidateForEvaluation,
  lessons: prepareLessons,
  host: (host: keyof typeof taskEvaluationHosts) => taskEvaluationHosts[host],
};

type HarnessRequest = Extract<Request, { method: 'harness' }>['params'];

export async function runHarness(request: HarnessRequest, query: QueryOptions):Promise<import('@wombat/protocol').HarnessResult> {
  if (query.signal?.aborted) throw new CoreError('CANCELLED', 'Cancelled');
  switch (request.action) {
    case 'agent_step': case 'agent_status': case 'agent_sessions': return agentAction(request,query,runHarness);
    case 'report_render': return report(request,query.render);
    case 'suite_plan': case 'suite_status': case 'suite_run': case 'suite_resume': return suiteAction(request,evaluationPorts,query.signal,query.stepDeadline,query.progress);
    case 'case_save': case 'case_get': case 'case_list': case 'case_update': case 'case_archive': case 'case_refresh': case 'case_export':
      return caseAction(request,(id,revision)=>archivedRevision(id,revision).project);
    case 'case_draft': return draftCase(request,evaluationPorts,query.signal);
    case 'check': case 'recheck': case 'check_findings': return checkWorkspace(request, checkPorts, query.signal);
    case 'propose': return proposeWorkspaceEdit(request);
    case 'skill_evaluate': return evaluateSkill(request,
      candidateForEvaluation(request.changeId, request.revision, true), staticWorkspaceHost,
      skillEvaluationHosts[request.host], query.signal);
    case 'lesson_propose': case 'lesson_confirm': case 'lesson_query': case 'lesson_review': case 'lesson_suspend': case 'lesson_holdout':
      return lessonAction(request, lessonPorts);
    case 'reflection': return reflect(request, evaluationPorts, attribution, query.signal);
    case 'reflection_review': return reviewReflection(request.reflectionId);
    case 'exploration_run': case 'exploration_status': return explore(request, evaluationPorts, query.signal,query.progress);
    case 'evaluation_plan': case 'evaluation_run': case 'evaluation_resume': case 'evaluation_rerun': case 'evaluation_status':
      return evaluationAction(request, evaluationPorts, query.signal);
    case 'change_review': case 'change_reselect': case 'change_apply': case 'change_undo': case 'change_recheck':
      return changeAction(request, supportsRepair, (ref, change) => recheckLessons(requireVerifiedChange(ref, change)));
  }
}
