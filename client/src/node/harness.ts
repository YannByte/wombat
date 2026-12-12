import type { Request } from '../generated/agent-request.js';
import { CoreError } from '../errors.js';
import type { QueryOptions } from '../client.js';
import { changeAction, proposeWorkspaceEdit } from './workspace-changes.js';
import { checkWorkspace } from './workspace-checks.js';

type HarnessRequest = Extract<Request, { method: 'harness' }>['params'];

export async function runHarness(request: HarnessRequest, query: QueryOptions) {
  if (query.signal?.aborted) throw new CoreError('CANCELLED', 'Cancelled');
  switch (request.action) {
    case 'check': case 'recheck': case 'check_findings': return checkWorkspace(request, query.signal);
    case 'propose': return proposeWorkspaceEdit(request);
    case 'change_review': case 'change_reselect': case 'change_apply': case 'change_undo': return changeAction(request);
  }
}
