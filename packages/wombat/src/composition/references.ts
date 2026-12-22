import type {Operations,Reference} from '@wombat/interface-cli';
import {CoreError} from '@wombat/runtime/contracts';
import {fingerprint} from '@wombat/runtime';
import {localStorage} from '@wombat/storage';
import {enforce} from './policy.js';

const invalid=()=>new CoreError('INVALID_DEFINITION','Invalid project reference.',{field:'reference'});
function key(workspaceId:string,value:Reference){
  const target=value.kind==='D'?{id:value.id,checkId:value.checkId}:value;
  const suffix=value.kind==='D'&&value.position?':'+value.position:'';
  return value.kind+fingerprint({workspaceId,target}).slice(0,10)+suffix;
}

// Local shortcuts are immutable indexes. Domain operations still check the
// original identity, revision, activation, evidence and execution scope.
export const references:NonNullable<Operations['references']>={
  remember(project,items){
    enforce('reference.save',['read']);
    const io=localStorage().entry;
    const ws=io.files.open(project);
    return io(ws,db=>items.map(item=>{
      const value:Reference=JSON.parse(JSON.stringify(item));
      const ref=key(ws.workspaceId,value);
      const prior=db.read('cli-reference-v1',ref);
      if(!prior) db.save('cli-reference-v1',ref,value,0);
      else if(fingerprint(prior.value as object)!==fingerprint(value)) throw invalid();
      return ref;
    }));
  },
  resolve(project,ref){
    enforce('reference.read',['read']);
    const io=localStorage().entry;
    const ws=io.files.open(project);
    const value=io(ws,db=>db.read('cli-reference-v1',ref)?.value) as Reference|undefined;
    if(!value||key(ws.workspaceId,value)!==ref)throw invalid();
    return value;
  },
};
