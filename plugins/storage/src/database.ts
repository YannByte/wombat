import { CoreError } from '@wombat/runtime/contracts';
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, lstatSync, openSync, realpathSync, renameSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';


type Workspace = { project:string; workspaceId:string; root:string };
export const damaged = () => new CoreError('INVALID_RECORD','Unsupported or damaged workspace database.');
export const changed = () => new CoreError('CHANGE_CONFLICT','Storage record version changed.');
export const checksum = (body:string) => createHash('sha256').update(body).digest('hex');

function checkFiles(file:string) {
  for (const suffix of ['','-journal','-wal','-shm']) {
    const location=file+suffix;
    const info=lstatSync(location,{throwIfNoEntry:false});
    if (!info && suffix) continue;
    if (!info?.isFile() || info.nlink!==1 || realpathSync(location)!==location ||
        process.platform!=='win32' && (info.mode & 0o077)) throw damaged();
  }
}

export function readWorkspaceIdentity(root:string):Workspace {
  const file=path.join(root,'workspace.db');
  try {
    checkFiles(file);
    const db=new DatabaseSync(file,{readOnly:true});
    try {
      db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=2000');
      if (db.prepare('PRAGMA user_version').get()?.user_version!==1) throw damaged();
      const info=db.prepare('SELECT project,id FROM identity WHERE singleton=1').get();
      if (typeof info?.project!=='string' || info.id!==checksum(info.project)) throw damaged();
      return {root,project:info.project,workspaceId:info.id};
    } finally { db.close(); }
  } catch { throw damaged(); }
}

export function connect<T>(workspace:Workspace,work:(db:DatabaseSync)=>T):T {
  const file=path.join(workspace.root,'workspace.db');
  try {
    checkFiles(file);
    const db=new DatabaseSync(file);
    try {
      db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=2000');
      if (db.prepare('PRAGMA user_version').get()?.user_version!==1) throw damaged();
      const info=db.prepare('SELECT project,id FROM identity WHERE singleton=1').get();
      if (info?.project!==workspace.project || info.id!==workspace.workspaceId) throw damaged();
      return work(db);
    } finally { db.close(); }
  } catch(error) {
    if (error instanceof CoreError) throw error;
    if (error instanceof Error && 'errcode' in error && error.errcode===5)
      throw new CoreError('WORKSPACE_BUSY','Another operation is updating this workspace.');
    throw damaged();
  }
}

// Called under the initialization lock. A failed initialization never replaces an existing database.
export function initializeStorage(workspace:Workspace) {
  const file=path.join(workspace.root,'workspace.db');
  if (!lstatSync(file,{throwIfNoEntry:false})) {
    const tmp=path.join(workspace.root,'tmp',randomUUID()+'.db');
    closeSync(openSync(tmp,'wx',0o600));
    try {
      const db=new DatabaseSync(tmp);
      try {
        db.exec(`BEGIN IMMEDIATE;
          PRAGMA user_version=1;
          CREATE TABLE identity(singleton INTEGER PRIMARY KEY CHECK(singleton=1), project TEXT NOT NULL, id TEXT NOT NULL) STRICT;
          CREATE TABLE records(owner TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL,
            body TEXT NOT NULL, sha256 TEXT NOT NULL, PRIMARY KEY(owner,kind,id)) STRICT;`);
        db.prepare('INSERT INTO identity VALUES(1,?,?)').run(workspace.project,workspace.workspaceId);
        db.exec('COMMIT');
      } finally { db.close(); }
      if (lstatSync(file,{throwIfNoEntry:false})) throw changed();
      renameSync(tmp,file);
    } finally { if (lstatSync(tmp,{throwIfNoEntry:false})) unlinkSync(tmp); }
  }
  connect(workspace,()=>undefined);
}
