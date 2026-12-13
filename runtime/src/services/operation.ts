import { CoreError } from '@wombat/protocol/shared';
import {createHash} from 'node:crypto';
import type { RecordStore } from '../storage.js';

export type Operation={key:string;inputSha256:string};
type Reference={id:string;revision?:string};

export function fingerprint(value:object):string {
  const encoded=JSON.stringify(value,(_key,item)=>item && typeof item==='object' && !Array.isArray(item)
    ?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
  return createHash('sha256').update(encoded).digest('hex');
}

// The store already scopes a receipt to its workspace and owning plugin.
// Persist a fingerprint and a reference, never a second copy of the result.
export function operation(name:string,id:string|undefined,input:object):Operation|undefined {
  if (id===undefined) return;
  return {key:name+':'+id,inputSha256:fingerprint(input)};
}

export function lookup(db:RecordStore,op:Operation):Reference|undefined {
  const row=db.read('operation',op.key);
  if (!row) return;
  const receipt=row.value as Reference & {inputSha256:string};
  if (!receipt || typeof receipt.id!=='string'||typeof receipt.inputSha256!=='string' ||
      receipt.revision!==undefined && !/^[a-f0-9]{64}$/.test(receipt.revision))
    throw new CoreError('INVALID_RECORD','Invalid operation reference.');
  if (receipt.inputSha256!==op.inputSha256)
    throw new CoreError('CHANGE_CONFLICT','The operation ID was used for different inputs.');
  return {id:receipt.id,revision:receipt.revision};
}

export function remember(db:RecordStore,op:Operation,ref:Reference) {
  db.save('operation',op.key,{...ref,inputSha256:op.inputSha256},0);
}
