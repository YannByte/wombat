import { lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CoreError } from '@wombat/protocol';
import type { EvaluationArtifact, EvaluationPlan } from '@wombat/protocol';
import { wombatWorkspace, assertDataOutside, atomicWrite, dataRoot, digest, readRegularBytes } from '../../infra/workspace-files.js';
import { evaluationArea, invalid, replan, type CandidateSnapshot } from './records.js';

const sandboxArea = 'evaluation-sandboxes-v1';
const artifactArea = 'evaluation-artifacts-v1';
const limit = 1024 * 1024;
const maxSnapshot = 4 * limit;
type Input = { path: string; sha256: string; executable: boolean; bytes: Buffer };

const hiddenSkillRoots = new Set(['.agents', '.claude', '.dsh']);
const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

export function safeFile(name: string): string {
  const parts = name.split('/');
  if (name.length > 256 || parts.some((piece, i) => !piece || piece === '.' || piece === '..' ||
      /[\x00-\x1f\x7f\\:*?"<>|]/.test(piece) || /[ .]$/.test(piece) || reserved.test(piece) || piece === 'node_modules' ||
      (piece.startsWith('.') && !(hiddenSkillRoots.has(piece) && parts[i + 1] === 'skills')))) {
    throw invalid('Use bounded workspace-relative paths without host settings, hidden files or traversal.');
  }
  return name;
}

export function safeCandidate(candidate: CandidateSnapshot): string {
  return safeFile(candidate.target.split(path.sep).join('/'));
}

export function collectInputs(candidate: CandidateSnapshot, chosen: readonly string[], frozen?: {
  caseId:string; inputs:EvaluationPlan['inputs'];
}): Input[] {
  const target = safeCandidate(candidate);
  const guards = new Map(candidate.dependencies.filter(item => item.sha256 !== null)
    .map(item => [path.relative(candidate.project, item.path).split(path.sep).join('/'), item.sha256]));
  const selected = [...new Set([...chosen, ...guards.keys()])].sort();
  if (selected.length > 32) throw new CoreError('RESOURCE_LIMIT', 'The task snapshot exceeds 32 files.');
  const spellings = new Set<string>([target.normalize('NFC').toLowerCase()]);
  let total = 0;
  return selected.map(name => {
    safeFile(name);
    const spelling = name.normalize('NFC').toLowerCase();
    if (spellings.has(spelling)) throw invalid('Snapshot paths conflict with each other or the selected candidate.');
    spellings.add(spelling);
    const old=frozen?.inputs.find(i=>i.path===name);
    if (frozen && (!old || !/^[a-f0-9-]{36}$/.test(frozen.caseId))) throw replan();
    const file=old && frozen ? path.join(wombatWorkspace(candidate.project).root,'fixtures',frozen.caseId,old.sha256)
      : path.join(candidate.project,name);
    const { bytes, mode } = readRegularBytes(file, limit);
    if (old && digest(bytes)!==old.sha256) throw replan();
    total += bytes.length;
    if (total > maxSnapshot) throw new CoreError('RESOURCE_LIMIT', 'The task snapshot exceeds its byte limit.');
    const sha256 = digest(bytes);
    if (guards.has(name) && guards.get(name) !== sha256) throw replan();
    return { path: name, bytes, sha256, executable: old?.executable ?? ((mode & 0o111) !== 0) };
  });
}

export function inputIdentities(inputs: Input[]): EvaluationPlan['inputs'] {
  return inputs.map(({ path, sha256, executable }) => ({ path, sha256, executable }));
}

export function snapshotDigest(candidate: CandidateSnapshot, inputs: EvaluationPlan['inputs']): string {
  return digest(JSON.stringify([candidate.project, safeCandidate(candidate),
    candidate.baseline === null ? null : digest(candidate.baseline), inputs]));
}

export function outsideProject(project: string): void {
  for (const area of ['workspaces', 'workspace-locks-v1', evaluationArea, sandboxArea, artifactArea, 'explorations-v1', 'blind-reviews-v1', 'reflections-v1', 'lessons-v1']) assertDataOutside(project, area);
}

export function withProbeDirectory<T>(probe: (home: string, workspace: string) => Promise<T>): Promise<T> {
  const parent = realpathSync(mkdtempSync(path.join(realpathSync(tmpdir()), 'wombat-evaluation-probe-')));
  const home = path.join(parent, 'host'), workspace = path.join(parent, 'workspace');
  mkdirSync(home, { mode: 0o700 });
  mkdirSync(workspace, { mode: 0o700 });
  return probe(home, workspace).finally(() => rmSync(parent, { recursive: true, force: true }));
}

export function sandbox(trialId: string, create = false) {
  const parent = path.join(dataRoot(sandboxArea, create), trialId);
  return { parent, home: path.join(parent, 'host'), workspace: path.join(parent, 'workspace') };
}

export function mountTrial(trialId: string, inputs: Input[], target: string, text: string | null) {
  const location = sandbox(trialId, true);
  mkdirSync(location.parent, { mode: 0o700 });
  mkdirSync(location.home, { mode: 0o700 });
  mkdirSync(location.workspace, { mode: 0o700 });
  for (const input of inputs) {
    const file = path.join(location.workspace, input.path);
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, input.bytes, { flag: 'wx', mode: input.executable ? 0o700 : 0o600 });
  }
  if (text !== null) {
    const file = path.join(location.workspace, target);
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, text, { flag: 'wx', mode: 0o600 });
  }
  return location;
}

export function clearTrial(trialId: string): void {
  const { parent } = sandbox(trialId);
  rmSync(parent, { recursive: true, force: true, maxRetries: 3 });
}

function storedPath(trialId: string, name: string, create = false): string {
  return path.join(dataRoot(artifactArea, create), trialId + '-' + digest(name));
}

export function findArtifacts(plan: EvaluationPlan, trialId: string, partial: boolean): EvaluationArtifact[] {
  const { workspace } = sandbox(trialId);
  const files = [...new Set(plan.criteria.flatMap(item => item.kind === 'command' ? [] : [item.path]))];
  const known = new Map(plan.inputs.map(input => [input.path, input.sha256]));
  return files.map(name => {
    const file = path.join(workspace, safeFile(name));
    let bytes: Buffer;
    try {
      if (!lstatSync(file, { throwIfNoEntry: false })) return { path: name, status: 'missing', partial };
      ({ bytes } = readRegularBytes(file, limit));
    } catch { return { path: name, status: 'unreadable', partial }; }
    const sha256 = digest(bytes);
    const status = known.get(name) === sha256 ? 'unchanged' : known.has(name) ? 'changed' : 'new';
    if (status === 'unchanged') return { path: name, status, partial, sha256, bytes: bytes.length };
    const stored = storedPath(trialId, name, true);
    atomicWrite(stored, bytes, 0o600);
    return { path: name, status, partial, sha256, bytes: bytes.length, storedPath: stored };
  });
}

export function artifactsIntact(trialId: string, artifacts: EvaluationArtifact[]): boolean {
  return artifacts.every(item => {
    if (item.status !== 'new' && item.status !== 'changed') return true;
    const file = storedPath(trialId, item.path);
    // Reconstruct the owned path rather than trusting a path in the saved report.
    if (item.storedPath !== file) return false;
    try {
      const { bytes } = readRegularBytes(file, limit);
      return item.bytes === bytes.length && item.sha256 === digest(bytes);
    } catch { return false; }
  });
}

export function reviewText(trialId: string, artifacts: EvaluationArtifact[], name: string): string | undefined {
  const item = artifacts.find(value => value.path === name);
  if (!item || item.partial || !item.sha256 || !item.bytes || item.bytes > 16384 ||
      (item.status !== 'new' && item.status !== 'changed')) return;
  try {
    const { bytes } = readRegularBytes(storedPath(trialId, name), 16384);
    if (bytes.length !== item.bytes || digest(bytes) !== item.sha256) return;
    const value = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (value.trim() && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) return value;
  } catch { return; }
}
