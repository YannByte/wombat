import { lstatSync, opendirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { CoreError } from '@wombat/protocol';
import type { Evidence, Finding } from '@wombat/protocol';
import { digest, isMissing, readRegular, within } from './workspace-files.js';

export type Host = Finding['host'];
export type FactState = 'present' | 'missing' | 'unknown' | 'invalid' | 'irrelevant' | 'blocked' | 'shadowed';
export type Fact = { state: FactState; detail: string; source: string; fingerprint?: string };
export type Source = Fact & { text?: string; directory?: true };
export type Scope = { project: string; cwd: string; host: Host; hostVersion?: string };
export type Subject = {
  rule: string; identity: string; state: FactState; message: string; evidence: Evidence[];
  edit?: { file: Source; start: number; end: number; replacement: string; guards: Source[] };
  cause?: string; approval?: boolean;
};

export function scopedPath(root: string, base: string, value: string): string | undefined {
  if (!value || /[\x00-\x1f\x7f]/.test(value) || path.isAbsolute(value) || /^[a-z]:/i.test(value)) return;
  const result = path.resolve(base, value);
  return within(root, result) ? result : undefined;
}
export function evidence(fact: Fact, line?: number, column?: number): Evidence {
  return { source: fact.source, basis: 'static', detail: fact.detail,
    ...(fact.fingerprint ? { fingerprint: fact.fingerprint } : {}),
    ...(line ? { line } : {}), ...(column ? { column } : {}),
  };
}
export function collectFiles(project: string, signal?: AbortSignal) {
  const sources = new Map<string, Source>();
  const parsed = new Map<Source, unknown>();
  const directories = new Map<string, { directories: string[]; files: string[]; complete: boolean; absent?: boolean } | undefined>();
  const exclusions = new Map<string, string>();
  const checkCancellation = () => {
    if (signal?.aborted) throw new CoreError('CANCELLED', 'Cancelled');
  };
  const observe = (name: string): Source => {
    checkCancellation();
    const prior = sources.get(name);
    if (prior) return prior;
    if (!within(project, name)) return { state: 'unknown', source: name, detail: 'Outside the readable scope.' };
    let value: Source;
    let existing = name === project ? project : path.dirname(name);
    try {
      while (within(project, existing) && !lstatSync(existing, { throwIfNoEntry: false })) existing = path.dirname(existing);
      if (!within(project, existing) || realpathSync(existing) !== existing || !lstatSync(existing).isDirectory()) {
        value = { state: 'unknown', source: name, detail: 'The parent directory is not a readable project directory.' };
      } else {
        const info = lstatSync(name);
        if (info.isSymbolicLink()) {
          value = { state: 'unknown', source: name, detail: 'Symbolic links are not followed, including links to workspace files.' };
        } else if (info.isDirectory() && realpathSync(name) === name) {
          value = { state: 'present', source: name, directory: true, detail: 'Workspace directory exists. Its contents were not read.' };
        } else if (!info.isFile() || realpathSync(name) !== name) {
          value = { state: 'unknown', source: name, detail: 'The path is not a regular file in the readable scope.' };
        } else {
          const { text } = readRegular(name, 128 * 1024);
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
      if (lstatSync(name).isDirectory() && realpathSync(name) === name) {
        names = { directories: [], files: [], complete: true };
        const directory = opendirSync(name);
        try {
          for (;;) {
            checkCancellation();
            const entry = directory.readSync();
            if (!entry) break;
            if (entry.isDirectory()) names.directories.push(entry.name);
            if (entry.isFile()) names.files.push(entry.name);
          }
        } finally { directory.closeSync(); }
        names.directories.sort();
      }
    } catch (error) {
      if (error instanceof CoreError) throw error;
      if (isMissing(error) && names === undefined) names = { directories: [], files: [], complete: true, absent: true };
      else if (names) names.complete = false;
    }
    if (!names) exclusions.set(name, 'Directory could not be listed within the readable scope.');
    directories.set(name, names);
    return names;
  };
  return { file, reference: observe, json, list, checkCancellation,
    readFiles: () => [...sources.values()].filter(source => source.text !== undefined).map(source => source.source),
    exclusions: () => [...exclusions].map(([path, reason]) => ({ path, reason })),
  };
}
export type Files = ReturnType<typeof collectFiles>;
export const object = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));
export const lineAt = (value: string, offset: number) => value.slice(0, offset).split('\n').length;
export const ancestors = (root: string, cwd: string): string[] => {
  const result = [cwd];
  while (result[0] !== root) result.unshift(path.dirname(result[0]!));
  return result;
};

export const definition = (rule: string, source: Source, state: FactState, message: string, key = '', location?: number): Subject => ({
  rule, identity: source.source + '#' + key, state, message, evidence: [evidence(source, location)],
});
