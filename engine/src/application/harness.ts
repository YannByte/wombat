import type { AgentRequest as Request } from '@wombat/protocol';
import { CoreError } from '@wombat/protocol';
import type { QueryOptions } from '../query-options.js';
import { changeAction, proposeChange, proposeWorkspaceEdit, skillCandidateForEvaluation } from '../domains/change/index.js';
import { evaluateSkill } from '../domains/evaluation/index.js';
import { checkWorkspace, supportsRepair } from '../domains/check/index.js';
import { skillEvaluationHosts, staticWorkspaceHost } from '../hosts/index.js';

const checkPorts: Parameters<typeof checkWorkspace>[1] = {
  host: staticWorkspaceHost,
  createRepair: edit => proposeChange({ ...edit, origin: 'check' }).changeId,
};

type HarnessRequest = Extract<Request, { method: 'harness' }>['params'];

export async function runHarness(request: HarnessRequest, query: QueryOptions) {
  if (query.signal?.aborted) throw new CoreError('CANCELLED', 'Cancelled');
  switch (request.action) {
    case 'check': case 'recheck': case 'check_findings': return checkWorkspace(request, checkPorts, query.signal);
    case 'propose': return proposeWorkspaceEdit(request);
    case 'skill_evaluate': return evaluateSkill(request,
      skillCandidateForEvaluation(request.changeId, request.revision), staticWorkspaceHost,
      skillEvaluationHosts[request.host], query.signal);
    case 'change_review': case 'change_reselect': case 'change_apply': case 'change_undo': return changeAction(request, supportsRepair);
  }
}
