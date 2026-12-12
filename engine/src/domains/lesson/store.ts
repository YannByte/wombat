import { randomUUID } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { CoreError, validateHarnessResult } from '@wombat/protocol';
import type { LessonResult, LessonRevision } from '@wombat/protocol';
import { assertDataOutside, atomicWrite, dataRoot, digest, readRegular, withWorkspaceLock } from '../../infra/workspace-files.js';
import { object } from '../../infra/workspace-inventory.js';

const area = 'lessons-v1';
const limit = 2 * 1024 * 1024;
const damaged = () => new CoreError('INVALID_RECORD', 'Unsupported or damaged lesson journal.');
export const invalid = (message: string) => new CoreError('INVALID_ARGUMENT', message);
export const unavailable = (message: string) => new CoreError('LESSON_UNAVAILABLE', message);
export type Reference = NonNullable<LessonRevision['previous']>;
export type Draft = Omit<LessonRevision, 'lessonId' | 'revision' | 'status' | 'reason'>;

export function result(project: string, lessons: LessonRevision[] = []): LessonResult {
  return { kind: 'lesson', outputVersion: 1, project, lessons, conflicts: [] };
}

function fingerprint(item: LessonRevision) {
  const { revision, status, reason, ...frozen } = item;
  return digest(JSON.stringify(frozen));
}

export function find(items: LessonRevision[], ref: Reference): LessonRevision {
  const item = items.find(row => row.lessonId === ref.lessonId && row.revision === ref.revision);
  if (!item) throw unavailable('The lesson revision does not belong to this workspace.');
  return item;
}

export function append(items: LessonRevision[], draft: Draft, reason?: string) {
  const previous = draft.previous && find(items, draft.previous);
  if (previous && (previous.status === 'superseded' ||
      items.some(item => item.lessonId === previous.lessonId && item.status === 'confirmed' && item !== previous))) {
    throw unavailable('The lesson changed. Review its current revision.');
  }
  const item: LessonRevision = { ...draft, lessonId: previous?.lessonId ?? randomUUID(), revision: '', status: 'pending', reason };
  item.revision = fingerprint(item);
  const existing = items.find(row => row.lessonId === item.lessonId && row.revision === item.revision);
  if (existing) return existing;
  if (items.length >= 512) throw new CoreError('RESOURCE_LIMIT', 'The workspace lesson journal is full.');
  items.push(item);
  return item;
}

function load(file: string, project: string): LessonRevision[] {
  if (!lstatSync(file, { throwIfNoEntry: false })) return [];
  let value: unknown;
  try { value = JSON.parse(readRegular(file, limit).text); } catch { throw damaged(); }
  if (!object(value) || value.version !== 1 || value.project !== project || !Array.isArray(value.items) ||
      value.items.length > 512 || value.sha256 !== digest(JSON.stringify(value.items))) throw damaged();
  const items: LessonRevision[] = [];
  for (const raw of value.items) {
    if (!validateHarnessResult(result(project, [raw])) || raw.project !== project || raw.revision !== fingerprint(raw)) throw damaged();
    items.push(raw);
  }
  return items;
}

export function journal<T>(workspace: string, action: (items: LessonRevision[], project: string) => T): T {
  if (!path.isAbsolute(workspace)) throw invalid('Choose an absolute workspace.');
  const project = realpathSync(workspace);
  if (!lstatSync(project).isDirectory()) throw invalid('Choose a workspace directory.');
  assertDataOutside(project, area);
  assertDataOutside(project, 'workspace-locks-v1');
  const file = path.join(dataRoot(area), digest(project) + '.json');
  return withWorkspaceLock(file, () => {
    const items = load(file, project);
    const before = JSON.stringify(items);
    const response = action(items, project);
    const after = JSON.stringify(items);
    if (before !== after) {
      const json = JSON.stringify({ version: 1, project, items, sha256: digest(after) });
      if (Buffer.byteLength(json) > limit) throw new CoreError('RESOURCE_LIMIT', 'The lesson journal exceeds the storage limit.');
      atomicWrite(file, json, 0o600);
    }
    return response;
  }, true);
}
