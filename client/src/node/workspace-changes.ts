import { randomUUID } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { CoreError } from '../errors.js';
import { assertDataOutside, atomicWrite, dataRoot, digest, isMissing, readRegular, withWorkspaceLock, within } from './workspace-files.js';
import type { ChangeResult } from '../generated/harness-response.js';
import { object } from './checks/facts.js';

type Guard = { path: string; sha256: string | null };
type Edit = { project: string; path: string; before: string; after: string; origin: ChangeResult['origin']; guards?: Guard[] };
type Record = Edit & {
  version: 1; id: string; revision: string; phase: ChangeResult['status'] | 'applying' | 'undoing';
};
const maxFile = 128 * 1024;
const maxRecord = 2 * 1024 * 1024;
const conflict = () => new CoreError('CHANGE_CONFLICT', 'The reviewed workspace version has changed.');
const revisionOf = (change: Edit) => digest(JSON.stringify([
  change.project, change.path, digest(change.before), digest(change.after), change.origin, change.guards ?? [],
]));
function diskPath(id: string): string {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) {
    throw new CoreError('INVALID_ARGUMENT', 'Invalid change or receipt identifier.');
  }
  return path.join(dataRoot('changes-v1'), id + '.json');
}
function save(file: string, change: Record): void {
  const json = JSON.stringify(change);
  if (Buffer.byteLength(json) > maxRecord) throw new CoreError('RESOURCE_LIMIT', 'The change record is too large.');
  atomicWrite(file, json, 0o600);
}
function read(file: string): Record {
  if (!lstatSync(file, { throwIfNoEntry: false })) throw new CoreError('CHANGE_NOT_FOUND', 'Change not found.');
  const entry: unknown = JSON.parse(readRegular(file, maxRecord).text);
  if (!object(entry) || entry.version !== 1 || typeof entry.id !== 'string' || diskPath(entry.id) !== file ||
      typeof entry.revision !== 'string' || typeof entry.project !== 'string' || typeof entry.path !== 'string' ||
      typeof entry.before !== 'string' || typeof entry.after !== 'string' ||
      (entry.origin !== 'check' && entry.origin !== 'trial' && entry.origin !== 'skill') ||
      (entry.phase !== 'proposed' && entry.phase !== 'applying' && entry.phase !== 'applied' &&
        entry.phase !== 'undoing' && entry.phase !== 'undone') ||
      !path.isAbsolute(entry.project) || !path.isAbsolute(entry.path) || !within(entry.project, entry.path)) throw conflict();
  const guards: Guard[] = [];
  if (entry.guards !== undefined) {
    if (!Array.isArray(entry.guards)) throw conflict();
    for (const guard of entry.guards) {
      if (!object(guard) || typeof guard.path !== 'string' || !path.isAbsolute(guard.path) || !within(entry.project, guard.path) ||
          (guard.sha256 !== null && (typeof guard.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(guard.sha256)))) throw conflict();
      guards.push({ path: guard.path, sha256: guard.sha256 });
    }
  }
  const change: Record = { version: 1, id: entry.id, revision: entry.revision, project: entry.project, path: entry.path,
    origin: entry.origin, before: entry.before, after: entry.after, phase: entry.phase, guards };
  if (revisionOf(change) !== change.revision) throw conflict();
  return change;
}
function atTarget(change: Edit, expected?: string): ReturnType<typeof readRegular> {
  if (!within(change.project, change.path) || realpathSync(change.project) !== change.project) throw conflict();
  const current = readRegular(change.path, maxFile);
  if (expected !== undefined && current.text !== expected) throw conflict();
  return current;
}
function diff(change: Edit): string {
  const keepNewline = (s: string) => s.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const before = keepNewline(change.before), after = keepNewline(change.after);
  let start = 0, end = 0;
  while (start < Math.min(before.length, after.length) && before[start] === after[start]) start++;
  while (end < Math.min(before.length, after.length) - start && before.at(-1 - end) === after.at(-1 - end)) end++;
  const previous = before.slice(start, before.length - end);
  const next = after.slice(start, after.length - end);
  const name = path.relative(change.project, change.path).split(path.sep).join('/');
  const lines = (items: string[], prefix: string) => items.map(line => prefix + line +
    (line.endsWith('\n') ? '' : '\n\\ No newline at end of file\n')).join('');
  return `--- a/${name}\n+++ b/${name}\n@@ -${start + Number(previous.length > 0)},${previous.length} +${start + Number(next.length > 0)},${next.length} @@\n` +
    lines(previous, '-') + lines(next, '+');
}
function result(change: Record): ChangeResult {
  if (change.phase === 'applying' || change.phase === 'undoing') throw conflict();
  return { outputVersion: 2, kind: 'change', changeId: change.id, revision: change.revision, project: change.project,
    path: change.path, origin: change.origin, beforeHash: digest(change.before), afterHash: digest(change.after),
    diff: diff(change), status: change.phase, ...(change.phase === 'proposed' ? {} : { receiptId: change.id }),
  };
}
function record(file: string, change: Record): void {
  if (change.phase !== 'applying' && change.phase !== 'undoing') return;
  const current = atTarget(change).text;
  if (current === change.after) change.phase = 'applied';
  else if (current === change.before) change.phase = change.phase === 'applying' ? 'proposed' : 'undone';
  else throw conflict();
  save(file, change);
}
export function proposeChange(edit: Edit, id: string = randomUUID()): ChangeResult {
  if (edit.before === edit.after || [edit.before, edit.after].some(content => Buffer.byteLength(content) > maxFile)) throw conflict();
  assertDataOutside(edit.project, 'changes-v1');
  assertDataOutside(edit.project, 'workspace-locks-v1');
  const file = diskPath(id);
  return withWorkspaceLock(edit.project, () => {
    const revision = revisionOf(edit);
    if (lstatSync(file, { throwIfNoEntry: false })) {
      const saved = read(file);
      if (saved.revision !== revision) throw conflict();
      record(file, saved);
      return result(saved);
    }
    atTarget(edit, edit.before);
    const change: Record = { ...edit, id, revision, version: 1, phase: 'proposed' };
    save(file, change);
    return result(change);
  });
}
export function changeAction(action: 'change_review' | 'change_apply' | 'change_undo', id: string, revision?: string): ChangeResult {
  const file = diskPath(id);
  const initial = read(file);
  return withWorkspaceLock(initial.project, () => {
    const change = read(file);
    if (initial.project !== change.project) throw conflict();
    record(file, change);
    if (action === 'change_review') return result(change);
    if (action === 'change_apply' && revision !== change.revision) throw conflict();
    const applying = action === 'change_apply';
    if ((applying && change.phase === 'applied') || (!applying && change.phase === 'undone')) {
      atTarget(change, applying ? change.after : change.before);
      return result(change);
    }
    if (change.phase !== (applying ? 'proposed' : 'applied')) throw conflict();
    const expected = applying ? change.before : change.after;
    const verify = () => {
      const current = atTarget(change, expected);
      if (applying) for (const guard of change.guards ?? []) {
        if (!within(change.project, guard.path)) throw conflict();
        if (guard.sha256 === null) {
          if (lstatSync(guard.path, { throwIfNoEntry: false })) throw conflict();
        } else if (digest(readRegular(guard.path, 256 * 1024).text) !== guard.sha256) throw conflict();
      }
      return current;
    };
    const { mode } = verify();
    change.phase = applying ? 'applying' : 'undoing';
    save(file, change);
    atomicWrite(change.path, applying ? change.after : change.before, mode, verify);
    change.phase = applying ? 'applied' : 'undone';
    save(file, change);
    return result(change);
  });
}
export function findChange(id: string): ChangeResult | undefined {
  try { return changeAction('change_review', id); }
  catch (error) {
    if ((error instanceof CoreError && error.code === 'CHANGE_NOT_FOUND') || isMissing(error)) return undefined;
    throw error;
  }
}
