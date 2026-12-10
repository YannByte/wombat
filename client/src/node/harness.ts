import type { Request } from '../generated/agent-request.js';
import { CoreError } from '../errors.js';
import type { QueryOptions } from '../client.js';
import { createHarnessTrial, updateHarnessTrial } from './harness-state.js';
import { changeAction, findChange, proposeChange } from './workspace-changes.js';
import { checkWorkspace } from './workspace-checks.js';
import { nativeVersion } from './codex/process.js';
import { projectInstructionSources, runProjectHarnessTask, verifyProjectHarnessLoad } from './codex/task-trial.js';
import path from 'node:path';

type HarnessRequest = Extract<Request, { method: 'harness' }>['params'];
type Trial = ReturnType<typeof updateHarnessTrial>;

function trialChange(state: Trial) {
  if (state.phase !== 'complete' || state.recommendation !== 'review_composed' || !state.outcome) return;
  const existing = findChange(state.trialId);
  if (existing) return existing;
  return proposeChange({
    project: state.plan.project, path: state.plan.target, origin: 'trial',
    before: state.original, after: state.outcome.candidate,
    guards: [
      { path: path.join(state.plan.project, 'AGENTS.override.md'), sha256: null },
      ...state.plan.inputs.map(input => ({ path: path.join(state.plan.project, input.path), sha256: input.sha256 })),
    ],
  }, state.trialId);
}

function trialResult(state: Trial) {
  let changeId: string | undefined;
  try { changeId = trialChange(state)?.changeId; }
  catch (error) {
    if (!(error instanceof CoreError) || !['CHANGE_CONFLICT', 'WORKSPACE_CONFLICT'].includes(error.code)) throw error;
    // Keep the completed observation available even when its reviewed target drifted.
  }
  return { ...state, kind: 'trial' as const, ...(changeId ? { changeId } : {}) };
}

export async function runHarness(request: HarnessRequest, query: QueryOptions) {
  const options = { signal: query.signal ?? new AbortController().signal };
  const checkCancellation = () => {
    if (options.signal.aborted) throw new CoreError('CANCELLED', 'Cancelled');
  };
  checkCancellation();
  switch (request.action) {
    case 'check': case 'recheck': case 'check_findings': return checkWorkspace(request, options.signal);
    case 'change_review': return changeAction(request.action, request.changeId);
    case 'change_apply': return changeAction(request.action, request.changeId, request.revision);
    case 'change_undo': return changeAction(request.action, request.receiptId);
    case 'trial_plan': {
      if (request.executionHost === 'claude-code' || request.configurationHost === 'claude-code') {
        throw new CoreError('HOST_CAPABILITY_UNAVAILABLE', 'Claude Code is available for read-only checks.');
      }
      if (process.platform !== 'darwin' || process.arch !== 'arm64') {
        throw new CoreError('TRIAL_PROBE_PLATFORM', 'Harness trials require an Apple silicon Mac.');
      }
      const hostVersion = await nativeVersion(query, {});
      const globalInstructionSources = await projectInstructionSources();
      checkCancellation();
      return trialResult(createHarnessTrial({ ...request, hostVersion, globalInstructionSources }));
    }
    case 'trial_status': return trialResult(updateHarnessTrial({ action: 'status', trialId: request.trialId }));
    case 'trial_verify': {
      const state = updateHarnessTrial({ action: 'status', trialId: request.trialId });
      const change = findChange(request.trialId);
      if (change?.status !== 'applied' || !state.revision) {
        throw new CoreError('TRIAL_CONFLICT', 'Apply a reviewed trial change before checking its load.');
      }
      if (await nativeVersion(query, {}) !== state.plan.hostVersion) {
        throw new CoreError('TRIAL_HOST_CHANGED', 'The Codex version changed after planning.');
      }
      await verifyProjectHarnessLoad(state.plan.project, state.plan.target, state.revision, options);
      checkCancellation();
      return trialResult(updateHarnessTrial({ action: 'loaded', trialId: request.trialId, revision: state.revision }));
    }
    case 'trial_run': {
      const current = updateHarnessTrial({ action: 'status', trialId: request.trialId });
      if (await nativeVersion(query, {}) !== current.plan.hostVersion) {
        throw new CoreError('TRIAL_HOST_CHANGED', 'The Codex version changed after planning.');
      }
      const globalSources = await projectInstructionSources();
      checkCancellation();
      if (JSON.stringify(globalSources) !== JSON.stringify(current.plan.globalInstructionSources) ||
          (globalSources.length && !current.plan.includeGlobalInstructions)) {
        throw new CoreError('TRIAL_SESSION_INSTRUCTIONS', 'Review the global Codex instructions in the trial plan first.');
      }
      const { trialId, original, plan, directory } = updateHarnessTrial({ action: 'begin', trialId: request.trialId });
      let finished: Trial;
      try {
        const result = await runProjectHarnessTask({ ...plan, original }, directory, {
          ...options, stageTimeoutMs: plan.turnTimeoutSeconds * 1000,
        });
        checkCancellation();
        finished = updateHarnessTrial({
          action: 'finish', trialId,
          outcome: { model: result.model, candidate: result.candidate, rationale: result.rationale, report: result.report,
            stages: result.results.map(({ stage, checks }) => ({ stage, checks })) },
        });
      } catch (error) {
        const details = error instanceof CoreError ? error.details : undefined;
        const stage = details && typeof details === 'object' && 'stage' in details && typeof details.stage === 'string' ? details.stage : undefined;
        finished = updateHarnessTrial({ action: 'fail', trialId, code: error instanceof CoreError ? error.code : 'TRIAL_EXECUTION', stage });
        if (options.signal.aborted) throw error;
      }
      return trialResult(finished);
    }
  }
}
