import {createHash} from 'node:crypto';

export type Operation={key:string;inputSha256:string};

export function fingerprint(value:object):string {
  const encoded=JSON.stringify(value,(_key,item)=>item && typeof item==='object' && !Array.isArray(item)
    ?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
  return createHash('sha256').update(encoded).digest('hex');
}

// Callers persist only the operation key, input fingerprint and result reference.
export function operation(name:string,id:string|undefined,input:object):Operation|undefined {
  if (id===undefined) return;
  return {key:name+':'+id,inputSha256:fingerprint(input)};
}
