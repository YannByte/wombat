import { CoreError } from '@wombat/runtime/contracts';
import { randomUUID } from 'node:crypto';
import { closeSync, constants, fchmodSync, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync, mkdtempSync,
  openSync, readSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

import { digest, storageError, within } from '@wombat/runtime';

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

export function publishImmutable(root:string,file:string,contents:Uint8Array|string) {
  const temporary=mkdtempSync(path.join(root,'tmp','publish-'));
  const staged=path.join(temporary,'asset');
  try {
    const fd=openSync(staged,'wx',0o600);
    try { writeFileSync(fd,contents); fsyncSync(fd); }
    finally { closeSync(fd); }
    const expected=digest(contents);
    if (digest(readRegularBytes(staged,Buffer.byteLength(contents)).bytes)!==expected) throw storageError();
    linkSync(staged,file);
    syncDirectory(path.dirname(file));
  } finally { rmSync(temporary,{recursive:true,force:true}); }
}

export function keepSnapshot(root:string,revision:string,name:string,contents:Uint8Array|string) {
  if (!/^[a-f0-9]{64}$/.test(revision) || !/^(case\.yaml|suite\.yaml|lesson\.md|[a-f0-9]{64})$/.test(name)) throw storageError();
  const dir=privateDirectory(path.join(root,'artifacts','snapshots',revision));
  const file=path.join(dir,name);
  const expected=name.includes('.')?revision:name;
  if (digest(contents)!==expected) throw conflict();
  if (!lstatSync(file,{throwIfNoEntry:false})) publishImmutable(root,file,contents);
  if (digest(readRegularBytes(file,Buffer.byteLength(contents)).bytes)!==expected) throw storageError();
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

export function privateDirectory(directory: string) {
  if (!lstatSync(directory, { throwIfNoEntry: false })) {
    try { mkdirSync(directory, { mode: 0o700 }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code!=='EEXIST') throw error; }
  }
  const info = lstatSync(directory);
  if (!info.isDirectory() || realpathSync(directory) !== directory ||
      (process.platform !== 'win32' && (info.mode & 0o077))) throw storageError();
  return directory;
}

export function projectRoot(input: string) {
  if (!path.isAbsolute(input) || !lstatSync(realpathSync(input)).isDirectory()) {
    throw new CoreError('INVALID_ARGUMENT', 'Select an absolute project directory.');
  }
  const project = realpathSync(input);
  for (const area of ['workspaces','workspace-locks-v1']) assertDataOutside(project, area);
  return project;
}

export const workspaceRecordId=(project:string)=>digest(project).slice(0,12)+'_'+randomUUID();
