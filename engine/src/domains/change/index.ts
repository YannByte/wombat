import { skillTarget } from '../../infra/workspace-target.js';
import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { CoreError } from '@wombat/protocol';
import type { AgentRequest as Request } from '@wombat/protocol';
import type { ChangeResult } from '@wombat/protocol';
import { object } from '../../infra/workspace-inventory.js';
import {
  assertDataOutside, atomicWrite, dataRoot, digest, isMissing, readRegular, syncDirectory, withWorkspaceLock, within, writeNewFile,
} from '../../infra/workspace-files.js';

type Action = Extract<Request, { method: 'harness' }>['params'];
type Propose = Extract<Action, { action: 'propose' }>;
type ChangeAction = Extract<Action, { action: 'change_review' | 'change_reselect' | 'change_apply' | 'change_undo' | 'change_recheck' }>;
type Guard = { path: string; sha256: string | null };
type Evidence = NonNullable<ChangeResult['checkEvidence']>;
type ApplyRequest = Extract<ChangeAction, { action: 'change_apply' }>;
type TrialReference = NonNullable<ApplyRequest['verification']>;
type Lineage = { lessonUses?: ChangeResult['lessonUses']; baseline: TrialReference; parents: NonNullable<ChangeResult['parents']> };
type VerifyEvaluation = (reference: TrialReference,
  change: { changeId: string; project: string; revision: string; activationVersion?: number; baseline?: TrialReference }) => void;
type VerifyEvidence = (project: string, changeId: string, evidence: Evidence) => boolean;
type Edit = {
  project: string; path: string; before: string | null; after: string; origin: ChangeResult['origin'];
  goal: string; guards: Guard[]; checkEvidence?: Evidence; lineage?: Lineage;
};
type Candidate = Omit<Edit, 'project' | 'path'> & { revision: string };
type Directory = { path: string; dev: number; ino: number };
type Phase = 'applying' | 'applied' | 'undoing' | 'undone';
type Application = {
  receiptId: string; revision: string; activationVersion: number; phase: Phase; directories: Directory[]; verification?: TrialReference;
};
type Selection = { requestId: string; expected: number; revision: string; reason: string; verification?: TrialReference };
type Change = {
  version: 2; id: string; project: string; path: string; activeRevision: string; activationVersion: number;
  revisions: Candidate[]; applications: Application[]; selections: Selection[];
};

const area = 'changes-v2';
const maxFile = 128 * 1024;
const maxRecord = 2 * 1024 * 1024;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const fingerprint = /^[a-f0-9]{64}$/;
const digestOrAbsent = (text: string | null) => text === null ? null : digest(text);
const conflict = () => new CoreError('CHANGE_CONFLICT', 'The reviewed workspace version has changed.');
const invalid = (message: string) => new CoreError('INVALID_ARGUMENT', message);
const missing = () => new CoreError('CHANGE_NOT_FOUND', 'Change or receipt not found.');
const validText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value);
const validVersion = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const validDigest = (value: unknown): value is string => typeof value === 'string' && fingerprint.test(value);
const targetIn = (project: string, target: unknown): target is string =>
  typeof target === 'string' && path.isAbsolute(target) && target === path.normalize(target) &&
  target !== project && within(project, target);
const receiptSuffix = (id: string, value: unknown): value is string =>
  typeof value === 'string' && value.startsWith(id + '.') && uuid.test(value.slice(id.length + 1));

function diskPath(id: string, create = false): string {
  if (!uuid.test(id)) throw invalid('Invalid change identifier.');
  return path.join(dataRoot(area, create), id + '.json');
}

function revisionOf(project: string, target: string, candidate: Omit<Candidate, 'revision'>): string {
  const { before, after, origin, goal, guards, checkEvidence } = candidate;
  return digest(JSON.stringify([
    project, path.relative(project, target), digestOrAbsent(before), digest(after), origin, goal,
    guards.map(guard => [guard.path, guard.sha256]), checkEvidence?.checkId, checkEvidence?.findingId, ...(candidate.lineage ? [candidate.lineage] : []),
  ]));
}

function isGuard(project: string, value: unknown): value is Guard {
  return object(value) && targetIn(project, value.path) && (value.sha256 === null || validDigest(value.sha256));
}

function isEvidence(value: unknown): value is Evidence {
  return object(value) && typeof value.checkId === 'string' && uuid.test(value.checkId) && validText(value.findingId, 256);
}

function trialRef(value: unknown): value is TrialReference {
  return object(value) && ['evaluationId', 'runId', 'trialId'].every(key => typeof value[key] === 'string' && uuid.test(value[key]));
}

function validLineage(value: unknown): value is Lineage {
  return object(value) && trialRef(value.baseline) &&
    (value.lessonUses === undefined || (Array.isArray(value.lessonUses) && value.lessonUses.length <= 8 &&
      value.lessonUses.every(use => object(use) && typeof use.lessonId === 'string' && uuid.test(use.lessonId) &&
        validDigest(use.revision) && ['observation','convention','holdout'].some(kind => kind === use.basis) &&
        (use.effect === 'criterion' ? validText(use.criterionId, 512) :
          ((use.effect === 'practice' || use.effect === 'component') && validDigest(use.sha256)))))) &&
    Array.isArray(value.parents) && value.parents.length <= 2 &&
    value.parents.every(item => object(item) && typeof item.changeId === 'string' && uuid.test(item.changeId) && validDigest(item.revision));
}

function isCandidate(project: string, target: string, value: unknown): value is Candidate {
  if (!object(value) || !validDigest(value.revision) ||
      (value.before !== null && typeof value.before !== 'string') || typeof value.after !== 'string' ||
      !validText(value.goal, 512) ||
      !Array.isArray(value.guards) || !value.guards.every(guard => isGuard(project, guard)) ||
      (value.checkEvidence !== undefined && !isEvidence(value.checkEvidence))) return false;
  const { before, after, origin, goal, guards, checkEvidence } = value;
  if (origin !== 'check' && origin !== 'skill' && origin !== 'exploration') return false;
  const lineage = value.lineage;
  if (lineage !== undefined && !validLineage(lineage)) return false;
  if ((origin === 'exploration') !== (lineage !== undefined)) return false;
  return (checkEvidence === undefined || origin === 'check') && Buffer.from(after).toString('utf8') === after &&
    before !== after && Buffer.byteLength(after) <= maxFile && (before === null || Buffer.byteLength(before) <= maxFile) &&
    revisionOf(project, target, { before, after, origin, goal, guards, checkEvidence, lineage }) === value.revision;
}

function isDirectory(project: string, target: string, value: unknown): value is Directory {
  return object(value) && targetIn(project, value.path) && value.path !== target && within(value.path, target) &&
    Number.isSafeInteger(value.dev) && Number.isSafeInteger(value.ino);
}

function isApplication(id: string, project: string, target: string, value: unknown): value is Application {
  return object(value) && (value.verification === undefined || trialRef(value.verification)) && receiptSuffix(id, value.receiptId) && validDigest(value.revision) &&
    validVersion(value.activationVersion) && ['applying', 'applied', 'undoing', 'undone'].some(phase => phase === value.phase) &&
    Array.isArray(value.directories) && value.directories.every(dir => isDirectory(project, target, dir));
}

function isSelection(value: unknown): value is Selection {
  return object(value) && (value.verification === undefined || trialRef(value.verification)) && validText(value.requestId, 128) && validVersion(value.expected) &&
    validDigest(value.revision) && validText(value.reason, 512);
}

function readChange(file: string, id: string): Change {
  if (!lstatSync(file, { throwIfNoEntry: false })) throw missing();
  const contents = readRegular(file, maxRecord).text;
  let value: unknown;
  try { value = JSON.parse(contents); }
  catch { throw new CoreError('CHANGE_STORAGE_UNSUPPORTED', 'The change record could not be read.'); }
  if (!object(value) || value.version !== 2) {
    throw new CoreError('CHANGE_STORAGE_UNSUPPORTED', 'This change record format is unsupported.');
  }
  const { project, path: target, activeRevision, activationVersion } = value;
  if (value.id !== id || typeof project !== 'string' || !path.isAbsolute(project) || project !== path.normalize(project) ||
      !targetIn(project, target) || !validDigest(activeRevision) || !validVersion(activationVersion) ||
      !Array.isArray(value.revisions) || !value.revisions.every(revision => isCandidate(project, target, revision)) ||
      !Array.isArray(value.applications) || !value.applications.every(item => isApplication(id, project, target, item)) ||
      !Array.isArray(value.selections) || !value.selections.every(isSelection)) throw conflict();
  const { revisions, applications, selections } = value;
  const ids = new Set(revisions.map(item => item.revision));
  if (ids.size !== revisions.length || !ids.has(activeRevision) ||
      new Set(applications.map(item => item.receiptId)).size !== applications.length ||
      applications.some(item => !ids.has(item.revision) || item.activationVersion > activationVersion ||
        (item.phase !== 'undone' && (item.revision !== activeRevision || item.activationVersion !== activationVersion))) ||
      applications.filter(item => item.phase !== 'undone').length > 1 ||
      new Set(selections.map(item => item.requestId)).size !== selections.length ||
      selections.some(item => !ids.has(item.revision) || item.expected >= activationVersion)) throw conflict();
  return { version: 2, id, project, path: target, activeRevision, activationVersion, revisions, applications, selections };
}

function save(file: string, change: Change): void {
  const json = JSON.stringify(change);
  if (Buffer.byteLength(json) > maxRecord) throw new CoreError('RESOURCE_LIMIT', 'The change record is too large.');
  atomicWrite(file, json, 0o600);
}

// Every existing ancestor must be the directory selected by the reviewed path.
function checkAncestors(project: string, file: string): void {
  if (!targetIn(project, file) || realpathSync(project) !== project || !lstatSync(project).isDirectory()) throw conflict();
  let current = path.dirname(file);
  while (current !== project) {
    const info = lstatSync(current, { throwIfNoEntry: false });
    if (info && (!info.isDirectory() || realpathSync(current) !== current)) throw conflict();
    current = path.dirname(current);
  }
}
function readTarget(change: Pick<Change, 'project' | 'path'>): { text: string; mode: number } | null {
  checkAncestors(change.project, change.path);
  return lstatSync(change.path, { throwIfNoEntry: false }) ? readRegular(change.path, maxFile) : null;
}

function verifyBefore(change: Change, candidate: Candidate): ReturnType<typeof readTarget> {
  const current = readTarget(change);
  if ((current?.text ?? null) !== candidate.before) throw conflict();
  for (const guard of candidate.guards) {
    checkAncestors(change.project, guard.path);
    if (guard.sha256 === null) {
      if (lstatSync(guard.path, { throwIfNoEntry: false })) throw conflict();
    } else if (digest(readRegular(guard.path, 256 * 1024).text) !== guard.sha256) throw conflict();
  }
  return current;
}

function candidateOf(change: Change, revision = change.activeRevision): Candidate {
  const candidate = change.revisions.find(item => item.revision === revision);
  if (!candidate) throw new CoreError('CHANGE_NOT_FOUND', 'Candidate revision not found.');
  return candidate;
}

function diff(target: string, project: string, candidate: Candidate): string {
  const keepNewline = (s: string) => s.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const before = keepNewline(candidate.before ?? ''), after = keepNewline(candidate.after);
  let start = 0, end = 0;
  while (start < Math.min(before.length, after.length) && before[start] === after[start]) start++;
  while (end < Math.min(before.length, after.length) - start && before.at(-1 - end) === after.at(-1 - end)) end++;
  const previous = before.slice(start, before.length - end);
  const next = after.slice(start, after.length - end);
  const name = path.relative(project, target).split(path.sep).join('/');
  const lines = (items: string[], prefix: string) => items.map(line => prefix + line +
    (line.endsWith('\n') ? '' : '\n\\ No newline at end of file\n')).join('');
  const oldFile = candidate.before === null ? '/dev/null' : 'a/' + name;
  return '--- ' + oldFile + '\n+++ b/' + name + '\n@@ -' + (start + Number(previous.length > 0)) + ',' +
    previous.length + ' +' + (start + Number(next.length > 0)) + ',' + next.length + ' @@\n' +
    lines(previous, '-') + lines(next, '+');
}

function result(change: Change, candidate = candidateOf(change), supplied?: Application): ChangeResult {
  const application = supplied ?? change.applications.find(item =>
    item.revision === candidate.revision && item.phase === 'applied');
  const status = application?.phase ?? 'proposed';
  if (status === 'applying' || status === 'undoing') throw conflict();
  const { revision, goal, origin, before, after, checkEvidence } = candidate;
  return { outputVersion: 3, kind: 'change', changeId: change.id, revision, activeRevision: change.activeRevision,
    activationVersion: change.activationVersion, project: change.project, path: change.path, origin, goal,
    beforeHash: digestOrAbsent(before), afterHash: digest(after), diff: diff(change.path, change.project, candidate), status,
    ...(checkEvidence ? { checkEvidence } : {}),
    ...(candidate.lineage ? { parents: candidate.lineage.parents, lessonUses: candidate.lineage.lessonUses } : {}),
    ...(application ? { receiptId: application.receiptId, verification: application.verification } : {}),
  };
}

function removeCreatedDirectories(change: Change, application: Application): void {
  for (const dir of [...application.directories].reverse()) {
    checkAncestors(change.project, dir.path);
    const info = lstatSync(dir.path, { throwIfNoEntry: false });
    if (!info?.isDirectory() || info.ino !== dir.ino || info.dev !== dir.dev) continue;
    try { rmdirSync(dir.path); }
    catch (error) {
      if (!isMissing(error) && !(error instanceof Error && 'code' in error &&
          (error.code === 'ENOTEMPTY' || error.code === 'EEXIST'))) throw error;
    }
    syncDirectory(path.dirname(dir.path));
  }
}

function recover(file: string, change: Change): Phase | undefined {
  const pending = change.applications.find(item => item.phase === 'applying' || item.phase === 'undoing');
  if (!pending) return;
  const current = readTarget(change)?.text ?? null;
  const candidate = candidateOf(change, pending.revision);
  if (current === candidate.after) {
    pending.phase = 'applied';
  } else if (current === candidate.before) {
    removeCreatedDirectories(change, pending);
    if (pending.phase === 'undoing') {
      pending.phase = 'undone';
      change.activationVersion++;
    } else {
      change.applications = change.applications.filter(item => item !== pending);
    }
  } else throw conflict();
  save(file, change);
  return pending.phase;
}

function verifyLocation(project: string): void {
  assertDataOutside(project, area);
  assertDataOutside(project, 'workspace-locks-v1');
}

function update(id: string, work: (change: Change, file: string) => ChangeResult, receiptId?: string): ChangeResult {
  const file = diskPath(id);
  const initial = readChange(file, id);
  verifyLocation(initial.project);
  if (within(initial.project, file)) throw invalid('Wombat data must be outside the selected project.');
  return withWorkspaceLock(initial.project, () => {
    const change = readChange(file, id);
    if (change.project !== initial.project) throw conflict();
    if (receiptId && !change.applications.some(application => application.receiptId === receiptId)) throw missing();
    recover(file, change);
    return work(change, file);
  });
}

export function proposeChange(edit: Omit<Edit, 'guards'> & { guards?: Guard[] }): ChangeResult {
  const id = randomUUID();
  const { project, path: target, before, after, origin, goal, guards = [], checkEvidence, lineage } = edit;
  if (before === after || [before ?? '', after].some(content => Buffer.byteLength(content) > maxFile)) throw conflict();
  const candidate = { before, after, origin, goal, guards, checkEvidence, lineage,
    revision: revisionOf(project, target, { before, after, origin, goal, guards, checkEvidence, lineage }) };
  if (!isCandidate(project, target, candidate)) throw invalid('Invalid candidate details.');
  verifyLocation(project);
  const file = diskPath(id, true);
  if (within(project, file)) throw invalid('Wombat data must be outside the selected project.');
  return withWorkspaceLock(project, () => {
    if (lstatSync(file, { throwIfNoEntry: false })) throw conflict();
    const change: Change = { version: 2, id, project, path: target, activeRevision: candidate.revision, activationVersion: 1,
      revisions: [candidate], applications: [], selections: [] };
    verifyBefore(change, candidate);
    save(file, change);
    return result(change, candidate);
  });
}

export function proposeExploration(project: string, target: string, before: string | null, after: string,
  goal: string, lineage: Lineage): ChangeResult {
  if (!validLineage(lineage) || !targetIn(project, target)) throw invalid('Invalid exploration target or provenance.');
  return proposeChange({ project, path: target, before, after, origin: 'exploration', goal, lineage });
}

export function proposeWorkspaceEdit(request: Propose): ChangeResult {
  if ('changeId' in request) {
    return update(request.changeId, (change, file) => {
      if (change.activationVersion !== request.activationVersion || change.applications.some(item => item.phase === 'applied')) throw conflict();
      const current = candidateOf(change);
      verifyBefore(change, current);
      if (request.content === current.after) return result(change, current);
      if (request.content === current.before) throw invalid('The proposal must change the workspace file.');
      if (Buffer.byteLength(request.content) > maxFile) throw new CoreError('RESOURCE_LIMIT', 'The candidate file is too large.');
      if (Buffer.from(request.content).toString('utf8') !== request.content) throw invalid('The candidate must be valid UTF-8 text.');
      const edit = { before: current.before, after: request.content,
        origin: current.lineage ? 'exploration' as const : 'skill' as const,
        lineage: current.lineage ? { baseline: current.lineage.baseline, parents: [{ changeId: change.id, revision: current.revision }] } : undefined,
        goal: current.goal, guards: current.guards };
      const next = { ...edit, revision: revisionOf(change.project, change.path, edit) };
      if (!change.revisions.some(item => item.revision === next.revision)) change.revisions.push(next);
      change.activeRevision = next.revision;
      change.activationVersion++;
      save(file, change);
      return result(change);
    });
  }
  if (!path.isAbsolute(request.project) || !validText(request.goal, 512)) throw invalid('Specify an absolute workspace and a goal.');
  let project: string;
  try { project = realpathSync(request.project); }
  catch { throw invalid('The selected workspace is inaccessible.'); }
  if (!skillTarget.test(request.path)) {
    throw invalid('Choose one SKILL.md in a workspace Skill directory.');
  }
  const target = path.resolve(project, request.path);
  const before = readTarget({ project, path: target })?.text ?? null;
  if (digestOrAbsent(before) !== request.expectedSha256) throw conflict();
  return proposeChange({ project, path: target, before, after: request.content, origin: 'skill', goal: request.goal });
}

function verifyCheckEvidence(change: Change, candidate: Candidate, verifyEvidence: VerifyEvidence): void {
  const evidence = candidate.checkEvidence;
  if (!evidence) throw new CoreError('CHANGE_UNVERIFIED', 'The selected revision has no supported verification evidence.');
  if (!verifyEvidence(change.project, change.id, evidence)) {
    throw new CoreError('CHANGE_UNVERIFIED', 'The selected revision no longer has verifiable Check evidence.');
  }
}

function sameReference(a?: TrialReference, b?: TrialReference): boolean {
  return a?.evaluationId === b?.evaluationId && a?.runId === b?.runId && a?.trialId === b?.trialId;
}

function reselect(change: Change, file: string, request: Extract<ChangeAction, { action: 'change_reselect' }>, verifyEvidence: VerifyEvidence, verifyEvaluation: VerifyEvaluation): ChangeResult {
  if (!validText(request.requestId, 128) || !validText(request.reason, 512)) throw invalid('Provide a request ID and a selection reason.');
  const replay = change.selections.find(item => item.requestId === request.requestId);
  if (replay) {
    if (replay.expected !== request.activationVersion || replay.revision !== request.revision || replay.reason !== request.reason ||
        !sameReference(replay.verification, request.verification)) throw conflict();
    return result({ ...change, activeRevision: replay.revision, activationVersion: replay.expected + 1, applications: [] },
      candidateOf(change, replay.revision));
  }
  if (change.activationVersion !== request.activationVersion || change.activeRevision === request.revision ||
      change.applications.some(item => item.phase === 'applied')) throw conflict();
  const candidate = candidateOf(change, request.revision);
  if (candidate.checkEvidence && !request.verification) verifyCheckEvidence(change, candidate, verifyEvidence);
  else {
    if (!request.verification) throw new CoreError('CHANGE_UNVERIFIED', 'Select a verified candidate trial.');
    verifyEvaluation(request.verification, { changeId: change.id, project: change.project, revision: candidate.revision,
      baseline: candidate.lineage?.baseline });
  }
  verifyBefore(change, candidate);
  change.activeRevision = candidate.revision;
  change.activationVersion++;
  change.selections.push({ requestId: request.requestId, expected: request.activationVersion,
    revision: request.revision, reason: request.reason, verification: request.verification });
  save(file, change);
  return result(change, candidate);
}

function createDirectories(change: Change, application: Application, file: string): void {
  const missingPaths: string[] = [];
  for (let parent = path.dirname(change.path); parent !== change.project; parent = path.dirname(parent)) {
    if (lstatSync(parent, { throwIfNoEntry: false })) break;
    missingPaths.push(parent);
  }
  for (const directory of missingPaths.reverse()) {
    checkAncestors(change.project, directory);
    mkdirSync(directory);
    const info = lstatSync(directory);
    if (!info.isDirectory() || realpathSync(directory) !== directory) throw conflict();
    application.directories.push({ path: directory, dev: info.dev, ino: info.ino });
    save(file, change);
    syncDirectory(path.dirname(directory));
  }
}

function apply(change: Change, file: string, request: ApplyRequest, verifyEvidence: VerifyEvidence,
  verifyEvaluation: VerifyEvaluation): ChangeResult {
  const { revision, activationVersion, verification } = request;
  if (change.activeRevision !== revision || change.activationVersion !== activationVersion) throw conflict();
  const candidate = candidateOf(change);
  const currentApplication = change.applications.find(item => item.phase === 'applied');
  if (currentApplication) {
    if (currentApplication.activationVersion !== activationVersion || readTarget(change)?.text !== candidate.after) throw conflict();
    return result(change, candidate, currentApplication);
  }
  if (candidate.origin === 'check') verifyCheckEvidence(change, candidate, verifyEvidence);
  if (candidate.lineage && !verification) throw new CoreError('CHANGE_UNVERIFIED', 'An exploration requires verified improvement.');
  if (verification) {
    const selected = change.selections.some(item => item.expected + 1 === activationVersion &&
      item.revision === revision && sameReference(verification, item.verification));
    verifyEvaluation(verification, { changeId: change.id, project: change.project, revision,
      activationVersion: selected ? undefined : activationVersion, baseline: candidate.lineage?.baseline });
  }
  const before = verifyBefore(change, candidate);
  const application: Application = { receiptId: change.id + '.' + randomUUID(), revision, activationVersion,
    phase: 'applying', directories: [], verification };
  change.applications.push(application);
  save(file, change);
  if (before === null) {
    createDirectories(change, application, file);
    verifyBefore(change, candidate);
    writeNewFile(change.path, candidate.after);
  } else {
    atomicWrite(change.path, candidate.after, before.mode, () => verifyBefore(change, candidate));
  }
  if (recover(file, change) !== 'applied') throw conflict();
  return result(change, candidate, application);
}

function undo(change: Change, file: string, receiptId: string): ChangeResult {
  const application = change.applications.find(item => item.receiptId === receiptId);
  if (!application) throw missing();
  const candidate = candidateOf(change, application.revision);
  const current = readTarget(change);
  if (application.phase === 'undone') {
    if ((current?.text ?? null) !== candidate.before) throw conflict();
    return result(change, candidate, application);
  }
  if (application.phase !== 'applied' || current?.text !== candidate.after) throw conflict();
  const verify = () => { if (readTarget(change)?.text !== candidate.after) throw conflict(); };
  application.phase = 'undoing';
  save(file, change);
  if (candidate.before === null) {
    verify();
    unlinkSync(change.path);
    syncDirectory(path.dirname(change.path));
  } else {
    atomicWrite(change.path, candidate.before, current.mode, verify);
  }
  if (recover(file, change) !== 'undone') throw conflict();
  return result(change, candidate, application);
}

export function changeAction(request: ChangeAction, verifyEvidence: VerifyEvidence, verifyEvaluation: VerifyEvaluation): ChangeResult {
  if (request.action === 'change_undo' || request.action === 'change_recheck') {
    const id = request.receiptId.split('.')[0];
    if (!uuid.test(id) || !receiptSuffix(id, request.receiptId)) throw missing();
    return update(id, (change, file) => {
      if (request.action === 'change_undo') return undo(change, file, request.receiptId);
      const receipt = change.applications.find(item => item.receiptId === request.receiptId)!;
      const candidate = candidateOf(change, receipt.revision);
      if (receipt.phase !== 'applied' || readTarget(change)?.text !== candidate.after) throw conflict();
      return result(change, candidate, receipt);
    }, request.receiptId);
  }
  return update(request.changeId, (change, file) => {
    switch (request.action) {
      case 'change_review': {
        const candidate = candidateOf(change, request.revision);
        const last = [...change.applications].reverse().find(item => item.revision === candidate.revision);
        return result(change, candidate, last);
      }
      case 'change_reselect': return reselect(change, file, request, verifyEvidence, verifyEvaluation);
      case 'change_apply': return apply(change, file, request, verifyEvidence, verifyEvaluation);
    }
  });
}

export function candidateForEvaluation(changeId: string, revision: string, skillOnly = false):
  { project: string; target: string; activationVersion: number; baseline: string | null; candidate: string; dependencies: Guard[] } {
  const file = diskPath(changeId);
  const initial = readChange(file, changeId);
  verifyLocation(initial.project);
  if (within(initial.project, file)) throw invalid('Wombat data must be outside the selected project.');
  return withWorkspaceLock(initial.project, () => {
    const change = readChange(file, changeId);
    if (change.project !== initial.project) throw conflict();
    const candidate = candidateOf(change, revision);
    if (skillOnly && ((candidate.origin !== 'skill' && candidate.origin !== 'exploration') || path.basename(change.path) !== 'SKILL.md')) {
      throw invalid('Select a single-file Skill candidate revision.');
    }
    verifyBefore(change, candidate);
    return { project: change.project, target: path.relative(change.project, change.path), activationVersion: change.activationVersion,
      baseline: candidate.before, candidate: candidate.after, dependencies: candidate.guards };
  });
}

// An archived revision remains readable after application or undo. Never use this read to authorize writes.
export function archivedRevision(changeId: string, revision: string) {
  const change = readChange(diskPath(changeId), changeId);
  verifyLocation(change.project);
  const candidate = candidateOf(change, revision);
  const receipt = change.applications.filter(item => item.revision === revision).at(-1);
  const target = path.relative(change.project, change.path).split(path.sep).join('/');
  return { project: change.project, target, before: candidate.before, after: candidate.after,
    parents: candidate.lineage?.parents ?? [], phase: receipt?.phase, guards: candidate.guards };
}
