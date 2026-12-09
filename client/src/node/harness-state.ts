import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { CoreError } from '../errors.js';
import type { Outcome, Response, Input } from '../generated/harness-trial.js';
import type { Request } from '../generated/agent-request.js';
import { validate } from '../generated/validate-harness-trial.js';

import { assertDataOutside, atomicWrite, dataRoot, digest, readRegular, withWorkspaceLock, within } from './workspace-files.js';

type PublicRequest = Extract<Request, { method: 'harness' }>['params'];
type PlanRequest = Extract<PublicRequest, { action: 'trial_plan' }> & {
  globalInstructionSources: Input[];
  hostVersion: string;
};
type TrialAction =
  | { action: 'status'; trialId: string }
  | { action: 'begin'; trialId: string }
  | { action: 'finish'; trialId: string; outcome: Outcome }
  | { action: 'fail'; trialId: string; code: string; stage?: string | undefined }
  | { action: 'loaded'; trialId: string; revision: string };

const storageVersion = 3;
const maxText = 16 * 1024;
const maxFile = 256 * 1024;
const maxState = 512 * 1024;
const stages = ['baseline', 'general', 'domain', 'composed'];
const knownStages = new Set([...stages, 'host', 'propose', 'compose']);
const invalid = (message: string) => new CoreError('INVALID_ARGUMENT', message);
const conflict = () => new CoreError('TRIAL_CONFLICT', 'The trial or project file changed. Review its current state.');
const bounded = (value: string, limit: number) =>
  Boolean(value.trim()) && Buffer.byteLength(value) <= limit && !value.includes('\0');
const fileExists = (file: string) => Boolean(lstatSync(file, { throwIfNoEntry: false }));

function relative(value: string): string {
  if (value.length > 240 || value.split('/').some(part => !/^[a-z0-9_-][a-z0-9._-]*$/i.test(part))) {
    throw invalid('Select ordinary named files relative to the project.');
  }
  return value;
}

function save(state: Response): void {
  const serialized = JSON.stringify({ version: storageVersion, state });
  if (Buffer.byteLength(serialized) > maxState) throw conflict();
  atomicWrite(path.join(state.directory, 'state.json'), serialized, 0o600);
}

export function createHarnessTrial(request: PlanRequest): Response {
  if (!path.isAbsolute(request.project) || !bounded(request.task, maxText) ||
      !request.files.length || request.files.length > 24 || !request.checks.length || request.checks.length > 16) {
    throw invalid('Select a project, a task, its files, and independent checks.');
  }
  const project = realpathSync(request.project);
  const target = path.join(project, 'AGENTS.md');
  if (fileExists(path.join(project, 'AGENTS.override.md'))) {
    throw invalid('This trial supports a project whose root instructions are AGENTS.md.');
  }
  const original = readRegular(target, maxText).text;
  const names = new Set<string>();
  let total = 0;
  const inputs = request.files.map(file => {
    const local = relative(file);
    const key = local.toLowerCase();
    if (names.has(key) || /^(?:agents\.md|agents\.override\.md)$/.test(path.basename(key)) || key === 'deliverable.md') {
      throw invalid('Select distinct task materials apart from instruction files and deliverable.md.');
    }
    names.add(key);
    const text = readRegular(path.join(project, local), maxFile).text;
    total += Buffer.byteLength(text);
    if (total > 1024 * 1024) throw invalid('Selected task materials exceed the trial input limit.');
    return { path: local, sha256: digest(text) };
  });
  const checkIds = new Set<string>();
  let checkBytes = 0;
  for (const check of request.checks) {
    if (!bounded(check.id, 96) || checkIds.has(check.id)) throw invalid('Each check needs a distinct identifier.');
    checkIds.add(check.id);
    if (check.kind === 'command') {
      if (!bounded(check.command, 4096) || /[\r\n]/.test(check.command)) {
        throw invalid('Select one exact shell invocation to observe.');
      }
      checkBytes += Buffer.byteLength(check.command);
    } else {
      if (names.has(relative(check.path).toLowerCase())) {
        throw invalid('File checks must describe an output produced by the task.');
      }
      checkBytes += Buffer.byteLength(check.equals);
    }
    if (checkBytes > 128 * 1024) throw invalid('The checks exceed the trial limit.');
  }
  const trialId = randomUUID();
  assertDataOutside(project, 'trials-v3');
  assertDataOutside(project, 'workspace-locks-v1');
  const root = dataRoot('trials-v3');
  if (within(project, root)) throw invalid('The Wombat trial directory must be outside the project.');
  const directory = path.join(root, trialId);
  mkdirSync(directory, { mode: 0o700 });
  const state: Response = {
    outputVersion: 2, trialId, directory, phase: 'planned',
    plan: {
      project, target, configurationHost: request.configurationHost ?? 'codex', executionHost: request.executionHost ?? 'codex',
      hostVersion: request.hostVersion, task: request.task, originalSha256: digest(original), inputs, checks: request.checks,
      includeGlobalInstructions: request.includeGlobalInstructions ?? false,
      globalInstructionSources: request.globalInstructionSources,
      executions: 4, editorialSessions: 2, turnTimeoutSeconds: 300,
    },
    original, outcome: null, recommendation: null, revision: null, loaded: false, failure: null, failedStage: null,
  };
  save(state);
  return state;
}

function readState(directory: string, trialId: string): Response {
  let record: unknown;
  try {
    record = JSON.parse(readRegular(path.join(directory, 'state.json'), maxState).text);
  } catch {
    throw conflict();
  }
  if (!record || typeof record !== 'object' || !('version' in record) || record.version !== storageVersion || !('state' in record)) {
    throw conflict();
  }
  const { state } = record;
  if (!validate(state) || state.trialId !== trialId || state.directory !== directory ||
      state.plan.target !== path.join(state.plan.project, 'AGENTS.md') ||
      digest(state.original) !== state.plan.originalSha256) throw conflict();
  return state;
}

function verifyHash(file: string, expected: string): { mode: number } {
  let observed: ReturnType<typeof readRegular>;
  try { observed = readRegular(file, maxFile); } catch { throw conflict(); }
  if (digest(observed.text) !== expected) throw conflict();
  return observed;
}

function verifyInputs(state: Response): void {
  if (fileExists(path.join(state.plan.project, 'AGENTS.override.md'))) throw conflict();
  for (const input of state.plan.inputs) {
    verifyHash(path.join(state.plan.project, relative(input.path)), input.sha256);
  }
}

function candidateFor(state: Response, revision: string): string {
  const candidate = state.outcome?.candidate;
  if (!candidate || state.revision !== revision || digest(candidate) !== revision) throw conflict();
  return candidate;
}

function finish(state: Response, outcome: Outcome): void {
  if (state.phase !== 'running' || !bounded(outcome.candidate, maxText) ||
      !bounded(outcome.rationale, maxText) || !bounded(outcome.model, 96) ||
      !path.isAbsolute(outcome.report) || !within(state.directory, outcome.report) ||
      path.basename(outcome.report) !== 'report.json' || !lstatSync(outcome.report, { throwIfNoEntry: false })?.isFile() ||
      realpathSync(outcome.report) !== outcome.report || outcome.stages.length !== stages.length ||
      outcome.stages.some((stage, index) => stage.stage !== stages[index] ||
        stage.checks.length !== state.plan.checks.length ||
        stage.checks.some((check, checkIndex) => check.id !== state.plan.checks[checkIndex]?.id))) {
    throw conflict();
  }
  const before = outcome.stages[0]!.checks;
  const after = outcome.stages[3]!.checks;
  const improves = before.some((check, index) => !check.passed && after[index]!.passed);
  const regresses = before.some((check, index) => check.passed && !after[index]!.passed);
  state.revision = digest(outcome.candidate);
  state.recommendation = improves && !regresses && state.revision !== state.plan.originalSha256
    ? 'review_composed' : 'keep_baseline';
  state.outcome = outcome;
  state.phase = 'complete';
}

function transition(state: Response, request: TrialAction): Response {
  const target = state.plan.target;
  switch (request.action) {
    case 'status':
      if (state.loaded && state.revision) {
        try { verifyHash(target, state.revision); } catch { state.loaded = false; }
      }
      return state;
    case 'begin':
      if (state.phase !== 'planned') throw conflict();
      verifyHash(target, state.plan.originalSha256);
      verifyInputs(state);
      state.phase = 'running';
      break;
    case 'finish':
      finish(state, request.outcome);
      break;
    case 'fail':
      if (state.phase !== 'running') throw conflict();
      state.phase = 'incomplete';
      state.failedStage = request.stage && knownStages.has(request.stage) ? request.stage : null;
      state.failure = request.code.replace(/[^A-Z_]/g, '').slice(0, 60);
      break;
    case 'loaded':
      if (state.phase !== 'complete' || state.recommendation !== 'review_composed') throw conflict();
      candidateFor(state, request.revision);
      verifyHash(target, request.revision);
      state.loaded = true;
      break;
  }
  save(state);
  return state;
}

export function updateHarnessTrial(request: TrialAction): Response {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(request.trialId)) throw invalid('Invalid trial identifier.');
  const root = dataRoot('trials-v3');
  const directory = path.join(root, request.trialId);
  if (!lstatSync(directory, { throwIfNoEntry: false })?.isDirectory()) {
    throw new CoreError('TRIAL_NOT_FOUND', 'The trial could not be found.');
  }
  const initial = readState(directory, request.trialId);
  return withWorkspaceLock(initial.plan.project, () => {
    const state = readState(directory, request.trialId);
    if (state.plan.project !== initial.plan.project) throw conflict();
    return transition(state, request);
  });
}
