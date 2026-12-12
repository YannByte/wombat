import { createHash } from 'node:crypto';
import { closeSync, constants, fchmodSync, fstatSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync,
  openSync, readSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CoreError } from '@wombat/protocol';

export const digest = (content: string) => createHash('sha256').update(content).digest('hex');
const conflict = () => new CoreError('WORKSPACE_CONFLICT', 'The workspace file or storage path changed.');
export function readRegular(file: string, limit: number): { text: string; mode: number } {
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
      return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data.subarray(0, length)), mode: info.mode & 0o777 };
    } finally {
      closeSync(fd);
    }
  } catch {
    throw conflict();
  }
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

export function atomicWrite(file: string, contents: string, mode: number, verify?: () => void): void {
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

export function withWorkspaceLock<T>(project: string, work: () => T): T {
  const root = dataRoot('workspace-locks-v1');
  const file = path.join(root, digest(project) + '.sqlite');
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (info && (!info.isFile() || info.nlink !== 1)) throw conflict();
  const lease = new DatabaseSync(file);
  try {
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
