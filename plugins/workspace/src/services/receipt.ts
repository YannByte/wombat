import {CoreError} from '@wombat/runtime/contracts';
import type {RecordStore,RecordOperation as Operation} from '@wombat/runtime';

type Reference={id:string;revision?:string};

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
