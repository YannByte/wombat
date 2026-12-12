import { randomUUID } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { CoreError } from '@wombat/protocol';
import type { EvaluationPlan, EvaluationTrial, LessonUse } from '@wombat/protocol';
import type { TaskEvaluationHost, TaskHostBinding } from '../../hosts/ports.js';
import { digest, readRegular, readRegularBytes } from '../../infra/workspace-files.js';
import { artifactsIntact, collectInputs, inputIdentities, outsideProject, safeCandidate, safeFile, snapshotDigest, withProbeDirectory } from './task-files.js';
import { workspaceTarget,matchesLayout } from '../../infra/workspace-target.js';
import { overlay, fingerprints, verifiedOverlay } from './overlay.js';
import { note } from './roles.js';
import { conflict, invalid, readEvaluation, replan, result, saveEvaluation, type CandidateSnapshot, type EvaluationRecord, type PlanRequest } from './records.js';

export type EvaluationPorts = {
  candidate(changeId: string, revision: string): CandidateSnapshot;
  reserveSession?(): void;
  reviewerModel?:string;
  fixture?:{caseId:string;revision:string;inputs:EvaluationPlan["inputs"]};
  lessons(scope: Pick<EvaluationPlan, 'project' | 'host' | 'target' | 'taskKey' | 'lessons' | 'criteria'> &
    Partial<Pick<EvaluationPlan, 'model' | 'hostVersion' | 'isolation'>>, frozen: boolean,
    edit?: { before: string | null; after: string }): {
      criteria: EvaluationPlan['criteria']; uses: LessonUse[];
      advice: { topic: string; basis: string; practice: string; counterexample: string; invalidWhen: string }[];
    };
  proposal?: { before: string | null; after: string };
  host(host: EvaluationPlan['host']): TaskEvaluationHost | undefined;
};

export function baselineSnapshot(project: string, target: string): CandidateSnapshot {
  if (!path.isAbsolute(project) || !workspaceTarget(target)) {
    throw invalid('Choose an absolute workspace and an instruction file or workspace Skill.');
  }
  const root = realpathSync(project);
  if (!lstatSync(root).isDirectory()) throw invalid('Choose a workspace directory.');
  const file = path.join(root, safeFile(target));
  for (let dir = path.dirname(file); dir !== root; dir = path.dirname(dir)) {
    const info = lstatSync(dir, { throwIfNoEntry: false });
    if (info && (!info.isDirectory() || realpathSync(dir) !== dir)) throw replan();
  }
  const baseline = lstatSync(file, { throwIfNoEntry: false }) ? readRegular(file, 131072).text : null;
  return { project: root, target, baseline, candidate: '', dependencies: [], activationVersion: 1 };
}

function snapshot(request: PlanRequest, ports: EvaluationPorts) {
  return request.mode === 'baseline' ? baselineSnapshot(request.project, request.target) : ports.candidate(request.changeId, request.revision);
}

export function sourceIdentity(request: Pick<PlanRequest, 'source'>, project: string): EvaluationPlan['source'] {
  if (!request.source) return undefined;
  const { path: name, line } = request.source;
  const { bytes } = readRegularBytes(path.join(project, safeFile(name)), 1024 * 1024);
  if (line !== undefined && line > bytes.toString('utf8').split('\n').length) throw invalid('Source line is outside the selected evidence file.');
  return { path: name, ...(line === undefined ? {} : { line }), sha256: digest(bytes) };
}

export function baselineKey(plan: EvaluationPlan, includeLessons = true): string {
  return digest(JSON.stringify([plan.project, plan.snapshotSha256, plan.promptSha256,
    plan.reviewerModel,plan.effectiveScope ?? 'workspace',plan.userFiles ?? [],plan.taskKey, includeLessons ? plan.lessons?.map(item => [item.lessonId, item.revision]) : null,
    plan.host, plan.hostVersion, plan.isolation, plan.model, plan.trialTimeoutMs, plan.blind?.path, plan.blind?.dimensions,
    plan.criteria.map(item => item.kind === 'command' ? [item.id, item.kind, item.purpose, item.command] :
      [item.id, item.kind, item.purpose, item.path, item.kind === 'content' ? item.rubric : item.expectedSha256])]));
}

export function referencedBaseline(plan: EvaluationPlan): EvaluationTrial | undefined {
  const ref = plan.baseline;
  if (!ref) return undefined;
  const previous = readEvaluation(ref.evaluationId);
  const run = previous.runs.find(item => item.runId === ref.runId);
  const trial = run?.trials.find(item => item.trialId === ref.trialId);
  const spec = previous.plan.specs.find(item => item.specId === trial?.specId);
  const latest = run?.trials.filter(item => item.specId === spec?.specId).at(-1);
  if (baselineKey(plan) !== baselineKey(previous.plan) ||
      (previous.plan.exploration && JSON.stringify(plan.source) !== JSON.stringify(previous.plan.source)) ||
      run?.status === 'running' || !trial || latest !== trial ||
      spec?.variant !== 'baseline' || trial.status !== 'completed' || !artifactsIntact(trial.trialId, trial.artifacts)) {
    throw conflict('The referenced baseline no longer matches the plan or its evidence cannot be verified. Create a new evaluation plan.');
  }
  return trial;
}

async function bind(host: TaskEvaluationHost, model: string, signal?: AbortSignal): Promise<TaskHostBinding> {
  const deadline = AbortSignal.timeout(15000);
  return withProbeDirectory((home, workspace) => host.bind(home, workspace, model, signal ? AbortSignal.any([deadline, signal]) : deadline));
}

export function validateCriterion(item: EvaluationPlan['criteria'][number], target: string) {
  if (!item.id.trim() || /[\x00-\x1f\x7f]/.test(item.id)) throw invalid('Supply a nonempty criterion identifier.');
  if (item.kind === 'command') {
    if (!item.command.trim() || /[\x00-\x1f\x7f\u2028\u2029]/.test(item.command)) {
      throw invalid('Supply a literal, single-line command for command evidence.');
    }
    return;
  }
  if (safeFile(item.path).normalize('NFC').toLowerCase() === target.normalize('NFC').toLowerCase()) {
    throw invalid('Select an artifact outside the candidate target.');
  }
  if (item.kind === 'content' && !item.rubric.trim()) throw invalid('Supply a content rubric.');
}

export async function createPlan(request: PlanRequest, ports: EvaluationPorts, signal?: AbortSignal) {
  if (!request.prompt.trim() || !request.model.trim() || /[\x00-\x1f\x7f]/.test(request.model)) {
    throw invalid('Supply a task prompt and a fixed host model.');
  }
  const candidate = snapshot(request, ports);
  const exploration = request.mode === 'baseline' ? request.exploration : undefined;
  if (exploration && (!note(exploration.goal) || !note(exploration.preserve) ||
      !request.criteria.some(item => item.purpose === 'improve') || !request.criteria.some(item => item.purpose === 'preserve') ||
      (exploration.directions.includes('domain-specific') && !request.source?.line))) {
    throw invalid('Exploration requires improvement and preservation criteria. Cite a correction line for domain-specific proposals.');
  }
  outsideProject(candidate.project);
  const target = safeCandidate(candidate);
  const { lessons, taskKey } = request;
  const edit = ports.proposal ?? (request.mode === 'baseline' ? undefined :
    { before: candidate.baseline, after: candidate.candidate });
  const { criteria, uses } = ports.lessons({ project: candidate.project, target, host: request.host,
    lessons, taskKey, criteria: request.criteria }, !!ports.proposal, edit);
  const seen = new Set<string>();
  const artifacts = new Set<string>();
  for (const item of criteria) {
    validateCriterion(item, target);
    if (seen.has(item.id)) throw invalid('Criterion identifiers must be unique.');
    seen.add(item.id);
    if (item.kind !== 'command') artifacts.add(item.path);
  }
  if (request.blind && (!artifacts.has(request.blind.path) || request.mode === 'candidate' ||
      request.blind.dimensions.some(value => !value.trim()))) throw invalid('Blind comparison requires a selected artifact and quality dimensions.');
  if (artifacts.size > 4) {
    throw invalid('Select up to four artifact paths outside the candidate target.');
  }
  const effectiveScope = request.effectiveScope ?? 'workspace';
  const userFiles = fingerprints(overlay(effectiveScope, request.userFiles));
  const files = collectInputs(candidate, request.files ?? [],ports.fixture);
  const inputs = inputIdentities(files);
  const source = sourceIdentity(request, candidate.project);
  const canonical = (name: string) => name.normalize('NFC').toLowerCase();
  if (source && (canonical(source.path) === canonical(target) || inputs.some(input => canonical(input.path) === canonical(source.path)))) {
    throw invalid('Keep the correction source outside the executor snapshot.');
  }
  const mode = request.mode ?? 'compare';
  const baseline = request.mode === 'baseline' ? undefined : request.baseline;
  if (mode === 'candidate' && baseline) throw invalid('A reused baseline requires comparison mode.');
  const specs: EvaluationPlan['specs'] = [
    ...(mode !== 'candidate' && !baseline ? [{ specId: 'baseline', variant: 'baseline' as const }] : []),
    ...(request.mode === 'baseline' ? [] : [{ specId: 'candidate', variant: 'candidate' as const, revision: request.revision }]),
  ];
  const trialTimeoutMs = request.trialTimeoutMs ?? 30000;
  const runTimeoutMs = request.runTimeoutMs ?? Math.min(300000, trialTimeoutMs * (specs.length * (criteria.some(item => item.kind === 'content') ? 3 : 1) + (request.blind ? 2 : 1)));
  const maxAttempts = request.maxAttempts ?? specs.length * 2;
  if (maxAttempts < specs.length || runTimeoutMs < trialTimeoutMs || runTimeoutMs > 300000) {
    throw invalid('The evaluation budget cannot start all planned trials.');
  }

  if (exploration && (exploration.timeoutMs < trialTimeoutMs || exploration.maxSessions < (criteria.some(item => item.kind === 'content') ? 3 : 1))) {
    throw invalid('Reserve enough time and sessions for the baseline and its reviews.');
  }
  const host = ports.host(request.host);
  const acceptsInput = host?.acceptsInput;
  let binding: TaskHostBinding | undefined;
  let capabilityGap: string | undefined;
  if (userFiles.length && request.host !== 'codex') capabilityGap = 'OVERLAY_UNAVAILABLE';
  else if (!host) capabilityGap = 'ISOLATED_EXECUTION_UNAVAILABLE';
  else if (!matchesLayout(request.host,target)) {
    capabilityGap = 'HOST_LAYOUT_MISMATCH';
  } else if (request.host === 'claude-code' && (criteria.some(item => item.kind === 'command' || item.path !== 'answer.txt') ||
      inputs.some(item => item.path.toLowerCase() === 'answer.txt'))) capabilityGap = 'TEXT_DELIVERY_ONLY';
  else if (acceptsInput && specs.some(spec => {
    const text = spec.variant === 'baseline' ? candidate.baseline : candidate.candidate;
    return !acceptsInput(request.prompt, text === null ? files : [...files, { path: target, bytes: Buffer.from(text) }]);
  })) capabilityGap = 'TEXT_INPUT_UNSUPPORTED';
  else {
    try { binding = await bind(host, request.model, signal); }
    catch (error) {
      if (signal?.aborted) throw new CoreError('CANCELLED', 'Evaluation planning was cancelled.');
      if (!(error instanceof CoreError) && !(error instanceof Error && error.name === 'AbortError')) throw error;
      capabilityGap = error instanceof CoreError ? error.code : 'CODEX_TIMEOUT';
    }
  }
  if (signal?.aborted) throw new CoreError('CANCELLED', 'Evaluation planning was cancelled.');
  const plan: EvaluationPlan = {
    ...(ports.fixture?{fixture:{caseId:ports.fixture.caseId,revision:ports.fixture.revision}}:{}),
    reviewerModel:ports.reviewerModel,effectiveScope,userFiles,evaluationId: randomUUID(), ...(request.mode === 'baseline' ? { exploration } :
      { changeId: request.changeId, revision: request.revision, activationVersion: candidate.activationVersion }),
    ...(request.blind ? { blind: request.blind } : {}),
    project: candidate.project, target, status: binding ? 'ready' : 'blocked', ...(capabilityGap ? { capabilityGap } : {}),
    createdAt: new Date().toISOString(), mode, ...(baseline ? { baseline } : {}),
    host: request.host, model: request.model, ...(binding ? { hostVersion: binding.version, isolation: binding.isolation } : {}),
    promptSha256: digest(request.prompt), snapshotSha256: snapshotDigest(candidate, inputs), ...(source ? { source } : {}), inputs,
    ...(lessons ? { lessons, lessonUses: uses } : {}), ...(taskKey ? { taskKey } : {}),
    criteria: criteria.map(item => item.kind === 'command' ? { ...item, command: item.command.trim() } : item),
    trialTimeoutMs, runTimeoutMs, maxAttempts, specs,
  };
  if (plan.lessons && binding) ports.lessons(plan, true);
  referencedBaseline(plan);
  saveEvaluation({ version: 1, plan, request, runs: [], requests: [] });
  return result(plan);
}

export function verifyWorkspace({ plan, request }: EvaluationRecord, ports: EvaluationPorts) {
  try {
    const candidate = snapshot(request, ports);
    outsideProject(candidate.project);
    if (plan.lessons) ports.lessons(plan, true);
    const inputs = collectInputs(candidate, request.files ?? [],plan.fixture && {caseId:plan.fixture.caseId,inputs:plan.inputs});
    if (candidate.project !== plan.project || (plan.mode !== 'baseline' && candidate.activationVersion !== plan.activationVersion) || snapshotDigest(candidate, inputIdentities(inputs)) !== plan.snapshotSha256 ||
        JSON.stringify(sourceIdentity(request, candidate.project)) !== JSON.stringify(plan.source)) throw replan();
    const mounted = verifiedOverlay(plan.effectiveScope,plan.userFiles,request.userFiles);
    return { candidate, inputs, mounted };
  } catch (error) {
    if (!(error instanceof CoreError) || error.code === 'WORKSPACE_BUSY') throw error;
    throw replan();
  }
}

export async function verifyHost(plan: EvaluationPlan, ports: EvaluationPorts, signal?: AbortSignal) {
  const host = ports.host(plan.host);
  if (!host || plan.status !== 'ready') throw new CoreError('EVALUATION_UNAVAILABLE', 'The frozen plan has no supported isolated host.');
  try {
    const binding = await bind(host, plan.model, signal);
    if (binding.version !== plan.hostVersion || binding.isolation !== plan.isolation) throw replan();
    return { host, binding:{...binding, effectiveScope:plan.effectiveScope,userFiles:plan.userFiles} };
  } catch (error) {
    if (signal?.aborted) throw new CoreError('CANCELLED', 'Evaluation was cancelled before execution.');
    if (!(error instanceof CoreError) && !(error instanceof Error && error.name === 'AbortError')) throw error;
    throw replan();
  }
}
