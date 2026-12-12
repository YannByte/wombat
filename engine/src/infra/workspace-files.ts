import { createHash } from 'node:crypto';
import { closeSync, constants, fchmodSync, fstatSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync,
  openSync, readSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CoreError } from '@wombat/protocol';

export const digest = (content: string | Uint8Array) => createHash('sha256').update(content).digest('hex');
const conflict = () => new CoreError('WORKSPACE_CONFLICT', 'The workspace file or storage path changed.');
export function readRegularBytes(file: string, limit: number): { bytes: Buffer; mode: number } {
  try {
    const info = lstatSync(file);
    if (!info.isFile() || info.nlink !== 1 || info.size > limit || realpathSync(file) !== file) throw conflict();
    const flags = process.platform === 'win32' ? constants.O_RDONLY : constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
    const fd = openSync(file, flags);
    try {
      const opened = fstatSync(fd);
      if (!opened.isFile() || opened.nlink !== 1 || opened.dev !== info.dev || opened.ino !== info.ino) throw conflict();
      const data = Buffer.alloc(limit + 1);
      let length = 0;
      while (length < data.length) {
        const count = readSync(fd, data, length, data.length - length, null);
        if (!count) break;
        length += count;
      }
      if (length > limit) throw conflict();
      return { bytes: data.subarray(0, length), mode: info.mode & 0o777 };
    } finally {
      closeSync(fd);
    }
  } catch {
    throw conflict();
  }
}

export function readRegular(file: string, limit: number): { text: string; mode: number } {
  const { bytes, mode } = readRegularBytes(file, limit);
  try { return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes), mode }; }
  catch { throw conflict(); }
}

function dataDirectory(area: string): string {
  const home = process.env.WOMBAT_DATA_HOME ??
    (process.platform === 'darwin' ? path.join(homedir(), 'Library', 'Application Support', 'Wombat') :
      process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA ?? path.join(homedir(), 'AppData', 'Local'), 'Wombat') :
        path.join(process.env.XDG_DATA_HOME ?? path.join(homedir(), '.local', 'share'), 'wombat'));
  return path.resolve(home, area);
}

export function assertDataOutside(project: string, area: string): void {
  const directory = dataDirectory(area);
  let current = directory;
  while (!lstatSync(current, { throwIfNoEntry: false })) current = path.dirname(current);
  if (within(project, path.resolve(realpathSync(current), path.relative(current, directory)))) {
    throw new CoreError('INVALID_ARGUMENT', 'Wombat data must be outside the selected project.');
  }
}

export function dataRoot(area: string, create = true): string {
  const directory = dataDirectory(area);
  if (create) mkdirSync(directory, { recursive: true, mode: 0o700 });
  const info = lstatSync(directory, { throwIfNoEntry: false });
  if (!info) return directory;
  if (!info.isDirectory()) throw conflict();
  return realpathSync(directory);
}

export function within(parent: string, child: string): boolean {
  const inside = path.relative(parent, child);
  return !path.isAbsolute(inside) && inside !== '..' && !inside.startsWith('..' + path.sep);
}

export function atomicWrite(file: string, contents: string | Uint8Array, mode: number, verify?: () => void): void {
  const parent = path.dirname(file);
  const temporary = mkdtempSync(path.join(parent, '.wombat-'));
  const staged = path.join(temporary, 'write');
  try {
    const fd = openSync(staged, 'wx', mode);
    try {
      if (process.platform !== 'win32') fchmodSync(fd, mode);
      writeFileSync(fd, contents);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    verify?.();
    renameSync(staged, file);
    syncDirectory(parent);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

export function syncDirectory(directory: string): void {
  if (process.platform === 'win32') return;
  const fd = openSync(directory, 'r');
  try { fsyncSync(fd); }
  finally { closeSync(fd); }
}

export function writeNewFile(file: string, contents: string): void {
  // Exclusive creation preserves a file that appears after precondition checks.
  const fd = openSync(file, 'wx', 0o600);
  try {
    writeFileSync(fd, contents);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  syncDirectory(path.dirname(file));
}

export function withWorkspaceLock<T>(project: string, work: () => T, wait = false): T {
  const root = dataRoot('workspace-locks-v1');
  const file = path.join(root, digest(project) + '.sqlite');
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (info && (!info.isFile() || info.nlink !== 1)) throw conflict();
  const lease = new DatabaseSync(file);
  try {
    if (wait) lease.exec('PRAGMA busy_timeout = 2000');
    try { lease.exec('BEGIN IMMEDIATE'); }
    catch (error) {
      if (error instanceof Error && 'errcode' in error && error.errcode === 5) {
        throw new CoreError('WORKSPACE_BUSY', 'Another operation is updating this workspace.');
      }
      throw error;
    }
    return work();
  } finally { lease.close(); }
}

export function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

export const storageError = () => new CoreError('INVALID_RECORD', 'Unsupported or damaged workspace record.');

export function privateDirectory(directory: string) {
  if (!lstatSync(directory, { throwIfNoEntry: false })) mkdirSync(directory, { mode: 0o700 });
  const info = lstatSync(directory);
  if (!info.isDirectory() || realpathSync(directory) !== directory ||
      (process.platform !== 'win32' && (info.mode & 0o077))) throw storageError();
  return directory;
}

export function workspaceSlug(name: string) {
  return name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,48).replace(/^-|-$/g,'') || 'workspace';
}

export function projectRoot(input: string) {
  if (!path.isAbsolute(input) || !lstatSync(realpathSync(input)).isDirectory()) {
    throw new CoreError('INVALID_ARGUMENT', 'Select an absolute project directory.');
  }
  const project = realpathSync(input);
  for (const area of ['workspaces','workspace-locks-v1']) assertDataOutside(project, area);
  return project;
}

export function wombatWorkspace(input: string) {
  const project = projectRoot(input);
  const workspaceId = digest(project);
  const name = workspaceSlug(path.basename(project)) + '-' + workspaceId.slice(0,12);
  const base = path.join('workspaces', name);
  const areas = ['cases','fixtures','suites','sessions','reports'] as const;
  for (const area of [base,...areas.map(dir => path.join(base,dir))]) assertDataOutside(project, area);
  return withWorkspaceLock(project, () => {
    const root = privateDirectory(path.join(dataRoot('workspaces'), name));
    const file = path.join(root,'workspace.json');
    if (lstatSync(file, {throwIfNoEntry:false})) {
      try {
        const {text,mode} = readRegular(file, 16384);
        const meta = JSON.parse(text);
        if (meta.version !== 1 || meta.project !== project || meta.workspaceId !== workspaceId ||
          new Date(meta.createdAt).toISOString() !== meta.createdAt ||
          (process.platform !== 'win32' && mode !== 0o600)) throw storageError();
      } catch { throw storageError(); }
    } else {
      const meta = {version:1, workspaceId, project, createdAt:new Date().toISOString()};
      atomicWrite(file, JSON.stringify(meta,null,2)+'\n', 0o600, () => {
        if (lstatSync(file,{throwIfNoEntry:false})) throw conflict();
      });
    }
    for (const area of areas) privateDirectory(path.join(root,area));
    return {root, project, workspaceId};
  }, true);
}

export function saveChecked(file: string, record: unknown, limit = 2 * 1024 * 1024) {
  const json = JSON.stringify({ record, sha256:digest(JSON.stringify(record)) },null,2)+'\n';
  if (Buffer.byteLength(json) > limit) throw new CoreError('RESOURCE_LIMIT','Workspace record exceeds its byte limit.');
  atomicWrite(file,json,0o600);
}

export function readChecked(file: string): unknown {
  try {
    const {record,sha256} = JSON.parse(readRegular(file,2 * 1024 * 1024).text);
    if (digest(JSON.stringify(record)) !== sha256) throw storageError();
    return record;
  } catch { throw storageError(); }
}
