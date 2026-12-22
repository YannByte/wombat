import { readlinkSync, lstatSync, realpathSync, readdirSync, opendirSync, mkdirSync, rmdirSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { storageError, type WorkspaceAccess } from '@wombat/runtime';
import { trialFile,trialSandbox,clearTrial, probe, publishTrial, saveSkillReport, skillSandbox } from './isolation.js';
import {
  projectRoot, assertDataOutside, workspaceRecordId, readRegularBytes, readRegular, privateDirectory,
  atomicWrite, writeNewFile, publishImmutable, keepSnapshot, syncDirectory,
} from './files.js';
import {wombatWorkspace,locateWorkspace,withWorkspaceLock} from './workspace.js';
import {acquire,live,release} from './leases.js';
import { CoreError } from '@wombat/runtime/contracts';
import { type StoragePort, type RecordStore } from '@wombat/runtime';
import { connect, checksum, changed, damaged } from './database.js';

type Workspace=Parameters<StoragePort>[0];
type Owner='workspace'|'evaluation'|'improvement'|'diagnosis'|'entry';
export type Storage=ReturnType<typeof localStorage>;

function transaction<T>(workspace:Workspace,owner:Owner,work:(store:RecordStore)=>T):T {
  return connect(workspace,db=>{
    db.exec('BEGIN IMMEDIATE');
    const result=work({
      ids(kind) {
        return db.prepare('SELECT id FROM records WHERE owner=? AND kind=? ORDER BY id').all(owner,kind).map(row=>String(row.id));
      },
      read(kind,id) {
        const row=db.prepare('SELECT body,sha256,version FROM records WHERE owner=? AND kind=? AND id=?').get(owner,kind,id);
        if (!row) return;
        if (typeof row.body!=='string' || checksum(row.body)!==row.sha256 || typeof row.version!=='number') throw damaged();
        return {value:JSON.parse(row.body) as unknown,version:row.version};
      },
      save(kind,id,value,expected) {
        const body=JSON.stringify(value);
        const write=expected===0
          ?db.prepare('INSERT INTO records VALUES(?,?,?,1,?,?) ON CONFLICT DO NOTHING').run(owner,kind,id,body,checksum(body))
          :db.prepare('UPDATE records SET version=version+1,body=?,sha256=? WHERE owner=? AND kind=? AND id=? AND version=?')
            .run(body,checksum(body),owner,kind,id,expected);
        if (write.changes!==1) throw changed();
        return expected+1;
      },
    });
    if (result instanceof Promise) throw new CoreError('INVALID_ARGUMENT','Storage transactions must be synchronous.');
    db.exec('COMMIT');
    return result;
  });
}

function* entries(directory:string) {
  const stream=opendirSync(directory);
  try {
    for (let entry=stream.readSync();entry;entry=stream.readSync()) yield entry;
  } finally { stream.closeSync(); }
}

// Only Workspace can edit project files. The other owners receive bounded
// publication methods that derive their destinations from verified identities.
export function localStorage() {
  const access={open:wombatWorkspace,locate:locateWorkspace,lock:withWorkspaceLock,
    projectRoot,assertDataOutside,workspaceRecordId};
  const reader={...access,readRegular,readRegularBytes,stat:lstatSync,canonical:realpathSync,entries};
  const leases=Object.freeze({acquire,live,release});
  const bind=<F extends WorkspaceAccess>(owner:Owner,files:F):StoragePort<F>=>Object.freeze(Object.assign(
    <T>(workspace:Workspace,work:(db:RecordStore)=>T)=>transaction(workspace,owner,work),
    {files:Object.freeze(files),leases}));
  return Object.freeze({
    workspace:bind('workspace',{...reader,readLink:readlinkSync,privateDirectory,atomicWrite,writeNewFile,publishImmutable,
      keepSnapshot,syncDirectory,names:(dir:string)=>readdirSync(dir),createDirectory:(dir:string)=>mkdirSync(dir),
      // File IDs can exceed Number.MAX_SAFE_INTEGER on Windows. Keep both
      // fields exact across the JSON round trip and never follow a link.
      directoryIdentity(directory:string) {
        const info=lstatSync(directory,{bigint:true,throwIfNoEntry:false});
        return info?.isDirectory() ? String(info.dev)+':'+String(info.ino) : undefined;
      },
      removeFile:unlinkSync,removeDirectory:rmdirSync}),
    diagnosis:bind('diagnosis',{...access,publishCheck(project:string,id:string,body:string,verify:()=>void) {
      if (!/^[0-9a-f-]{36}$/.test(id)) throw storageError();
      atomicWrite(path.join(wombatWorkspace(project).root,'reports','check-'+id+'.json'),body,0o600,verify);
    }}),
    evaluation:bind('evaluation',{...reader,userHome:()=>realpathSync(homedir()),
      probe,skillSandbox,trialFile,trialSandbox,publishTrial,clearTrial,saveSkillReport}),
    improvement:bind('improvement',{...access,probe}),
    entry:bind('entry',{...access,probe,saveSnapshot(project:string,html:string) {
      if(Buffer.byteLength(html)>8*1024*1024)throw storageError();
      const file=path.join(wombatWorkspace(project).root,'reports','report-'+workspaceRecordId(project)+'.html');
      writeNewFile(file,html);
      return file;
    }}),
  });
}
