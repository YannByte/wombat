import {randomUUID} from 'node:crypto';
import {closeSync,lstatSync,openSync,realpathSync,unlinkSync} from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startSegment,validLease,type Lease} from '@wombat/runtime';
import { wombatWorkspace } from './workspace.js';

const active=new Map<string,{db:DatabaseSync;file:string;ino:number}>();
const startedAt=Math.floor(performance.timeOrigin);
const leasePath=(project:string,id:string)=>path.join(wombatWorkspace(project).root,'tmp','worker-'+id+'.sqlite');

// A lock on an empty private file witnesses this particular worker, even after PID reuse.
// No transaction on the shared workspace database is held while an agent is working.
export function acquire(project:string,previousElapsed:number,timeoutMs:number):Lease {
  const id=randomUUID();
  const file=leasePath(project,id);
  closeSync(openSync(file,'wx',0o600));
  const db=new DatabaseSync(file);
  try {
    db.exec('BEGIN IMMEDIATE');
    active.set(id,{db,file,ino:lstatSync(file).ino});
    return {id,pid:process.pid,processStartedAt:startedAt,...startSegment(previousElapsed,timeoutMs)};
  } catch (error) { db.close(); throw error; }
}

function removeEmpty(file:string,ino:number) {
  const info=lstatSync(file,{throwIfNoEntry:false});
  if (info?.isFile() && info.ino===ino && info.size===0 && info.nlink===1) unlinkSync(file);
}

export function release(lease:Lease) {
  const witness=active.get(lease.id);
  if (!witness) return;
  active.delete(lease.id);
  witness.db.close();
  removeEmpty(witness.file,witness.ino);
}

export function live(project:string,lease:Lease) {
  if (!validLease(lease)) return false;
  if (lease.pid===process.pid) return lease.processStartedAt===startedAt && active.has(lease.id) && lease.expires>Date.now();
  const file=leasePath(project,lease.id);
  const info=lstatSync(file,{throwIfNoEntry:false});
  if (!info?.isFile() || info.nlink!==1 || info.size || realpathSync(file)!==file) return false;
  const db=new DatabaseSync(file);
  try {
    db.exec('BEGIN IMMEDIATE');
  } catch (error) {
    if (!(error instanceof Error && 'errcode' in error && error.errcode===5)) throw error;
    return lease.expires>Date.now();
  } finally {db.close();}
  removeEmpty(file,info.ino);
  return false;
}
