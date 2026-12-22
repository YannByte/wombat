import {CoreError} from '@wombat/runtime/contracts';
import {assertDataOutside,dataRoot,privateDirectory,projectRoot} from './files.js';
import {digest,scopedId,storageError,within,workspaceSlug} from '@wombat/runtime';
import {lstatSync,readdirSync,realpathSync} from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {initializeStorage,readWorkspaceIdentity} from './database.js';

export function withWorkspaceLock<T>(project: string, work: () => T, wait = false): T {
  const root = dataRoot('workspace-locks-v1');
  const file = path.join(root, digest(project) + '.sqlite');
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (info && (!info.isFile() || info.nlink !== 1)) throw storageError();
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

export function wombatWorkspace(input: string) {
  const project = projectRoot(input);
  const workspaceId = digest(project);
  const name = workspaceSlug(path.basename(project)) + '-' + workspaceId.slice(0,12);
  const base = path.join('workspaces', name);
  const areas = ['cases','fixtures','suites','lessons','artifacts','artifacts/tasks','artifacts/snapshots','artifacts/revisions','artifacts/trials','reports','tmp'] as const;
  for (const area of [base,...areas.map(dir => path.join(base,dir))]) assertDataOutside(project, area);
  // Evidence lookup during apply already holds the project write lock.
  return withWorkspaceLock('initialize:'+project, () => {
    const root = privateDirectory(path.join(dataRoot('workspaces'), name));
    for (const area of areas) privateDirectory(path.join(root,area));
    initializeStorage({root,project,workspaceId});
    return {root, project, workspaceId};
  }, true);
}

export function locateWorkspace(id:string) {
  if (!scopedId.test(id)) throw new CoreError('INVALID_ARGUMENT','Invalid workspace record identifier.');
  const base=dataRoot('workspaces',false);
  if (!lstatSync(base,{throwIfNoEntry:false})) return;
  const matches=readdirSync(base).filter(name=>name.endsWith('-'+id.slice(0,12)));
  if (matches.length===0) return;
  if (matches.length!==1) throw storageError();
  const root=privateDirectory(path.join(base,matches[0]));
  for (const area of ['tmp','reports','artifacts','artifacts/revisions','artifacts/trials','artifacts/snapshots']) {
    const directory=path.join(root,area);
    if (!lstatSync(directory,{throwIfNoEntry:false})?.isDirectory() || realpathSync(directory)!==directory) throw storageError();
  }
  const ws=readWorkspaceIdentity(root);
  if (matches[0]!==workspaceSlug(path.basename(ws.project))+'-'+ws.workspaceId.slice(0,12) ||
      projectRoot(ws.project)!==ws.project || within(ws.project,root)) throw storageError();
  return ws;
}
