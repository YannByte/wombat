import type { WorkspaceFiles, WorkspaceAccess } from '@wombat/runtime';
import { CoreError, type EvaluationPlan } from '@wombat/protocol/contracts';
import { digest } from '@wombat/runtime';
import path from 'node:path';
import { dependencyError, revisionDependencies } from '../domain/change/dependencies.js';
import type { WorkspaceLayout } from '../domain/workspace-target.js';
const invalid=(message:string)=>new CoreError('INVALID_ARGUMENT',message);
const replan=()=>new CoreError('CHANGE_CONFLICT','Workspace inputs changed. Create a new plan.');
export type CandidateSnapshot = {
  companions?:string[];
  contextGaps?:string[];
  additionalFiles?:{path:string;before:string|null;after:string|null;unsupported?:boolean;session?:boolean}[];
  project: string; target: string; activationVersion: number; baseline: string | null; candidate: string;
  dependencies: { path: string; sha256: string | null }[];
};

const limit = 1024 * 1024;
const maxSnapshot = 4 * limit;
export type SnapshotInput = { workspaceDependency?:boolean; path: string; sha256: string; executable: boolean; bytes: Buffer };
import { safeFile,snapshotPath } from '../domain/material-path.js';
export { safeFile };

export function safeCandidate(candidate: CandidateSnapshot): string {
  return snapshotPath(candidate.target.split(path.sep).join('/'));
}

export function collectInputs(io:WorkspaceFiles, candidate: CandidateSnapshot, chosen: readonly string[], frozen?: {
  caseId:string; revision?:string; inputs:EvaluationPlan['inputs'];
},directories:readonly string[]=[]): SnapshotInput[] {
  const target = candidate.target==='*'?undefined:safeCandidate(candidate);
  const guards = new Map(candidate.dependencies.filter(item => item.sha256 !== null)
    .map(item => [path.relative(candidate.project, item.path).split(path.sep).join('/'), item.sha256]));
  const selected = [...new Set([...chosen, ...guards.keys()])].sort();
  if (selected.length > 128) throw new CoreError('RESOURCE_LIMIT', 'The task snapshot exceeds 128 files.');
  const spellings = new Set<string>([...target?[target.normalize('NFC').toLowerCase()]:[],...candidate.additionalFiles?.map(f=>f.path.normalize('NFC').toLowerCase())??[]]);
  let total = 0;
  return selected.map(name => {
    if (frozen) snapshotPath(name);
    else safeFile(name,directories);
    const spelling = name.normalize('NFC').toLowerCase();
    if (spellings.has(spelling)) throw invalid('Snapshot paths conflict with each other or the selected candidate.');
    spellings.add(spelling);
    const old=frozen?.inputs.find(i=>i.path===name);
    if (frozen && (!old && !guards.has(name) || !/^[a-f0-9-]{36}$/.test(frozen.caseId))) throw replan();
    let file=path.join(candidate.project,name);
    // A dependency added by the Harness is pinned to the workspace. It is
    // not part of the Case archive and must be re-read on every execution.
    const live=!!frozen && (!old || old.workspaceDependency);
    if (old && frozen && !live) {
      const {root}=io.open(candidate.project);
      if (frozen.revision!==undefined && !/^[a-f0-9]{64}$/.test(frozen.revision)) throw replan();
      file=frozen.revision ? path.join(root,'artifacts','snapshots',frozen.revision,old.sha256)
        : path.join(root,'fixtures',frozen.caseId,old.sha256);
    }
    const { bytes, mode } = io.readRegularBytes(file, limit);
    if (old && (digest(bytes)!==old.sha256 || live && old.executable!==!!(mode&0o111))) throw replan();
    total += bytes.length;
    if (total > maxSnapshot) throw new CoreError('RESOURCE_LIMIT', 'The task snapshot exceeds its byte limit.');
    const sha256 = digest(bytes);
    if (guards.has(name) && guards.get(name) !== sha256) throw replan();
    return { path: name, bytes, sha256,...live?{workspaceDependency:true}:{}, executable: old?.executable ?? ((mode & 0o111) !== 0) };
  });
}

export function inputIdentities(inputs: SnapshotInput[]): EvaluationPlan['inputs'] {
  return inputs.map(({ path, sha256, executable,workspaceDependency }) => ({ path, sha256, executable,...workspaceDependency?{workspaceDependency}:{} }));
}

export function outsideProject(io:WorkspaceAccess, project: string): void {
  for (const area of ['workspaces', 'workspace-locks-v1']) io.assertDataOutside(project, area);
}

export function inspectTarget(io:WorkspaceFiles & {layout:WorkspaceLayout}, project: string, target: string, agent?:string) {
  if (!path.isAbsolute(project) || !(agent?io.layout.component(agent,target):io.layout.editEntry(target))) {
    throw invalid('Choose an absolute workspace and an instruction file or workspace Skill.');
  }
  const root = io.canonical(project);
  if (!io.stat(root).isDirectory()) throw invalid('Choose a workspace directory.');
  const file = path.join(root, target);
  for (let dir = path.dirname(file); dir !== root; dir = path.dirname(dir)) {
    const info = io.stat(dir, { throwIfNoEntry: false });
    if (info && (!info.isDirectory() || io.canonical(dir) !== dir)) throw replan();
  }
  const baseline = io.stat(file, { throwIfNoEntry: false }) ? io.readRegular(file, 131072).text : null;
  return {root,file,baseline};
}

export function baselineSnapshot(io:WorkspaceFiles & {layout:WorkspaceLayout}, project:string,target:string):CandidateSnapshot {
  const {root,file,baseline}=inspectTarget(io,project,target);
  const {guards, gaps}=revisionDependencies(io,root,[{path:file,after:baseline??''}]);
  if (gaps.length) throw dependencyError(gaps[0],'CHANGE_CONFLICT');
  return { project: root, target, baseline, candidate: '', dependencies: guards, activationVersion: 1 };
}

export function sourceIdentity(io:WorkspaceFiles, request: {source?:{path:string;line?:number}}, project: string): EvaluationPlan['source'] {
  if (!request.source) return undefined;
  const { path: name, line } = request.source;
  const { bytes } = io.readRegularBytes(path.join(project, safeFile(name)), 1024 * 1024);
  if (line !== undefined && line > bytes.toString('utf8').split('\n').length) throw invalid('Source line is outside the selected evidence file.');
  return { path: name, ...(line === undefined ? {} : { line }), sha256: digest(bytes) };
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

export function correctionText(io:WorkspaceFiles, project: string, source: NonNullable<EvaluationPlan['source']>): string {
  const { text } = io.readRegular(path.join(project, safeFile(source.path)), 1024 * 1024);
  if (digest(text) !== source.sha256) throw replan();
  const selected = source.line ? text.split(/\r?\n/)[source.line - 1] : text;
  if (!selected?.trim() || Buffer.byteLength(selected) > 4096) throw invalid('Select a nonempty correction of up to 4096 bytes.');
  return selected;
}
