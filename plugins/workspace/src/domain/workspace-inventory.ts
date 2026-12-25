import type {checkLinks} from './check-links.js';
import type { Inventory, WorkspaceFiles } from '@wombat/runtime';
import { CoreError, type Evidence, type AgentId } from '../contracts.js';
import { digest, isMissing, within } from '@wombat/runtime';
export {object} from '@wombat/runtime';
import path from 'node:path';

export type Agent = AgentId;
export type FactState = 'present' | 'missing' | 'unknown' | 'invalid' | 'irrelevant' | 'blocked' | 'shadowed';
export type Fact = { state: FactState; detail: string; source: string; fingerprint?: string };
export type Source = Fact & { text?: string; directory?: true; linkedTo?: string; linkedDirectory?: string };
export type Scope = { project: string; cwd: string; agent: Agent; agentVersion?: string };
export type NativeFact = {identity:string; state:FactState; detail:string; evidence:Evidence[]};

export function scopedPath(root: string, base: string, value: string): string | undefined {
  if (!value || /[\x00-\x1f\x7f]/.test(value) || path.isAbsolute(value) || /^[a-z]:/i.test(value)) return;
  const result = path.resolve(base, value);
  return within(root, result) ? result : undefined;
}
// Resolve against the verified file. Retain the host's path for references
// inside the same linked directory so graph edges still match native assets.
export function documentPath(project:string,file:Source,value:string) {
  const base=path.dirname(file.linkedTo??file.source);
  const target=scopedPath(project,base,value);
  if (!target || !file.linkedDirectory || !within(file.linkedDirectory,target)) return target;
  return scopedPath(project,path.dirname(file.source),path.relative(base,target)||'.');
}

export function evidence(fact: Fact, line?: number, column?: number): Evidence {
  return { source: fact.source, basis: 'static', detail: fact.detail,
    ...(fact.fingerprint ? { fingerprint: fact.fingerprint } : {}),
    ...(line ? { line } : {}), ...(column ? { column } : {}),
  };
}
type FileReader = Inventory & Partial<Pick<WorkspaceFiles,'readRegularBytes'>>;
export function collectFiles(io:FileReader, project: string, signal?: AbortSignal, overlay:ReadonlyMap<string,string>=new Map(),
    links?:ReturnType<typeof checkLinks>) {
  const sources = new Map<string, Source>();
  const added=new Map<string,Set<string>>();
  for (const file of overlay.keys()) {
    if (!within(project,file) || file===project || path.normalize(file)!==file) throw new CoreError('INVALID_ARGUMENT','Invalid revision path.');
    for (let entry=file;entry!==project;entry=path.dirname(entry)) {
      const parent=path.dirname(entry);
      const names=added.get(parent)??new Set<string>();
      names.add(path.basename(entry));
      added.set(parent,names);
    }
  }
  const parsed = new Map<Source, unknown>();
  const directories = new Map<string, { directories: string[]; files: string[]; complete: boolean; absent?: boolean } | undefined>();
  const exclusions = new Map<string, string>();
  const checkCancellation = () => {
    if (signal?.aborted) throw new CoreError('CANCELLED', 'Cancelled');
  };
  const linkFailure = 'Symbolic links must resolve to permitted, non-cyclic project instructions or Skills.';
  const observe = (name: string, physical=false): Source => {
    checkCancellation();
    const prior = sources.get(name);
    if (prior) return prior;
    if (!within(project, name)) return { state: 'unknown', source: name, detail: 'Outside the readable scope.' };
    const text=overlay.get(name);
    if (text!==undefined || added.has(name)) {
      const source:Source={source:name,state:'present',detail:'Resolved from the reviewed revision.',
        ...text===undefined?{directory:true}:{text,fingerprint:digest(text)}};
      sources.set(name,source);
      return source;
    }
    if (links) {
      try {
        const {target,linkedDirectory}=links.locate(name);
        if (target!==name) {
          if (physical) throw new Error(linkFailure);
          const original=observe(target,true);
          if (links.resolve(name)!==target) throw new Error(linkFailure);
          const alias={...original,source:name,linkedTo:target,linkedDirectory,detail:'Read-only project link. '+original.detail};
          sources.set(name,alias);
          if (alias.state==='unknown') exclusions.set(name,alias.detail);
          return alias;
        }
      } catch (error) {
        if (error instanceof CoreError) throw error;
        const blocked:Source={state:'unknown',source:name,detail:linkFailure};
        exclusions.set(name,linkFailure);
        sources.set(name,blocked);
        return blocked;
      }
    }
    let value: Source;
    let existing = name === project ? project : path.dirname(name);
    try {
      while (within(project, existing) && !io.stat(existing, { throwIfNoEntry: false })) existing = path.dirname(existing);
      if (!within(project, existing) || io.canonical(existing) !== existing || !io.stat(existing).isDirectory()) {
        value = { state: 'unknown', source: name, detail: 'The parent directory is not a readable project directory.' };
      } else {
        const info = io.stat(name);
        if (info.isSymbolicLink()) {
          value = { state: 'unknown', source: name, detail: 'Symbolic links are not followed, including links to workspace files.' };
        } else if (info.isDirectory() && io.canonical(name) === name) {
          value = { state: 'present', source: name, directory: true, detail: 'Workspace directory exists. Its contents were not read.' };
        } else if (!info.isFile() || io.canonical(name) !== name) {
          value = { state: 'unknown', source: name, detail: 'The path is not a regular file in the readable scope.' };
        } else if (io.readRegularBytes && /\.(?:pdf|docx?|xlsx?|pptx?|png|jpe?g|webp|zip|parquet|csv|jsonl)$/i.test(name)) {
          // Bind task materials by bytes. They are not instruction or configuration text.
          const { bytes } = io.readRegularBytes(name, 1024 * 1024);
          value = { state: 'present', source: name, detail: 'Verified workspace material.', fingerprint: digest(bytes) };
        } else {
          const { text } = io.readRegular(name, 128 * 1024);
          value = { state: 'present', source: name, detail: 'Readable workspace file.', text, fingerprint: digest(text) };
        }
      }
    } catch (error) {
      value = isMissing(error)
        ? { state: 'missing', source: name, detail: 'Path is absent in the readable project scope.' }
        : { state: 'unknown', source: name, detail: 'File is unreadable, linked, non-text, or exceeds the size limit.' };
    }
    sources.set(name, value);
    if (value.state === 'unknown') exclusions.set(name, value.detail);
    return value;
  };
  const file = (name: string): Source => {
    const value = observe(name);
    if (!value.directory) return value;
    const detail = 'The path is a directory. This check requires a regular file.';
    exclusions.set(name, detail);
    return { ...value, state: 'unknown', detail };
  };
  const json = (source: Source): unknown => {
    if (source.text === undefined) return;
    if (parsed.has(source)) return parsed.get(source);
    let value: unknown;
    try { value = JSON.parse(source.text); } catch { /* An invalid file has no parsed facts. */ }
    parsed.set(source, value);
    return value;
  };
  const list = (name: string) => {
    checkCancellation();
    if (directories.has(name)) return directories.get(name);
    if (!within(project, name)) return;
    let names: { directories: string[]; files: string[]; complete: boolean; absent?: boolean } | undefined;
    try {
      const target=links?.resolve(name)??name;
      if (io.stat(target).isDirectory() && io.canonical(target) === target) {
        names = { directories: [], files: [], complete: true };
        for (const entry of io.entries(target)) {
          checkCancellation();
          if (entry.isDirectory()) names.directories.push(entry.name);
          else if (entry.isFile()) names.files.push(entry.name);
          else if (links?.skillRoot(name)) {
            const child=path.join(name,entry.name);
            try {
              const resolved=links.resolve(child);
              if (resolved!==child && io.stat(resolved).isDirectory()) names.directories.push(entry.name);
            } catch {
              names.complete=false;
              exclusions.set(child,linkFailure);
            }
          }
        }
        if (links && links.resolve(name)!==target) {
          exclusions.set(name,linkFailure);
          return;
        }
        names.directories.sort();
      }
    } catch (error) {
      if (error instanceof CoreError) throw error;
      if (isMissing(error) && names === undefined) names = { directories: [], files: [], complete: true, absent: true };
      else if (names) names.complete = false;
    }
    if (!names) exclusions.set(name, 'Directory could not be listed within the readable scope.');
    if (names && added.has(name)) {
      for (const entry of added.get(name)!) {
        const items=overlay.has(path.join(name,entry))?names.files:names.directories;
        if (!items.includes(entry)) items.push(entry);
      }
      names.directories.sort();
      names.files.sort();
      delete names.absent;
    }
    directories.set(name, names);
    return names;
  };
  return { file, reference: (name:string)=>observe(name), json, list, checkCancellation,
    readFiles: () => [...sources.values()].filter(source => source.text !== undefined && !source.linkedTo).map(source => source.source),
    exclusions: () => [...exclusions].map(([path, reason]) => ({ path, reason })),
  };
}
export type Files = ReturnType<typeof collectFiles>;
export const lineAt = (value: string, offset: number) => value.slice(0, offset).split('\n').length;
export const ancestors = (root: string, cwd: string): string[] => {
  const result = [cwd];
  while (result[0] !== root) result.unshift(path.dirname(result[0]!));
  return result;
};

export const nativeFact = (source:Source,state:FactState,detail:string,key='',location?:number):NativeFact => ({
  identity:source.source+'#'+key,state,detail,evidence:[evidence(source,location)],
});

// Only for hosts that select the nearest Git marker within the project.
export function nearestGitRoot(files: Files, scope: Scope, label:string): {
  root: string;
  markerFound: boolean;
  uncertain: boolean;
  gap?: string;
} {
  const chain = ancestors(scope.project, scope.cwd);
  for (let i = chain.length - 1; i >= 0; i--) {
    const dir = chain[i]!;
    const marker = files.reference(path.join(dir, '.git'));
    if (marker.state === 'present') {
      return { root: dir, markerFound: true, uncertain: false };
    }
    if (marker.state === 'unknown') {
      return {
        root: scope.cwd,
        markerFound: false,
        uncertain: true,
        gap: `${label} project root could not be confirmed because ${marker.source} is unreadable.`,
      };
    }
  }
  const atFilesystemRoot = path.dirname(scope.project) === scope.project;
  if (atFilesystemRoot) {
    return { root: scope.cwd, markerFound: false, uncertain: false };
  }
  return {
    root: scope.cwd,
    markerFound: false,
    uncertain: true,
    gap: 'No .git root was found within the authorized workspace scope; outer directories above the authorized root were not searched.',
  };
}
