import {CoreError} from '@wombat/protocol/shared';
import {digest} from './services/paths.js';
import type {ReviewFiles} from './session.js';

const invalid=()=>new CoreError('CHANGE_UNVERIFIED','The authorized material set could not be verified.');
const filename=/^[a-z0-9]+-(?:trace\.json|index\.json|[0-9]+\.[a-z0-9]{1,10}(?:\.txt)?)$/i;

// Names are assigned by the caller. Source paths and labels are data, never mount points.
export function materialIndex(prefix:string, entries:unknown):ReviewFiles {
  if (!/^[a-z0-9]+$/i.test(prefix)) throw invalid();
  return {[prefix+'-index.json']:Buffer.from(JSON.stringify(entries,null,2)).toString('base64')};
}

export function roleView(...groups:readonly ReviewFiles[]) {
  const files:ReviewFiles={};
  const names=new Set<string>();
  for (const group of groups) {
    for (const [name,value] of Object.entries(group)) {
      const key=name.toLowerCase();
      if (!filename.test(name) || names.has(key) || typeof value!=='string') throw invalid();
      names.add(key);
      files[name]=value;
    }
  }
  const materials=Object.keys(files).sort().map(name=>{
    const bytes=Buffer.from(files[name],'base64');
    if (bytes.toString('base64')!==files[name]) throw invalid();
    return {path:'evidence/'+name,sha256:digest(bytes),bytes:bytes.length};
  });
  return {files:Object.freeze(files),materials,sha256:digest(JSON.stringify(materials))};
}
