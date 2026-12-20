import {CoreError} from '@wombat/protocol/contracts';
import {digest,materialIndex,object,type ReviewFiles} from '@wombat/runtime';

// The lookup table lives exactly as long as one authorized role view. Never
// deduplicate events, sample identities or references in the owner's records.
export function materialCatalog(files:ReviewFiles) {
  const names=new Map<string,string>();
  function publish(name:string,value:string) {
    const key=digest(Buffer.from(value,'base64'));
    const prior=names.get(key);
    if (prior) return prior;
    names.set(key,name);
    files[name]=value;
    return name;
  }
  let n=0;
  function payload(value:unknown) {
    const text=typeof value==='string';
    const bytes=Buffer.from(text?value:JSON.stringify(value));
    return {file:publish('part-'+(++n)+(text?'.txt':'.json'),bytes.toString('base64')),bytes:bytes.length,encoding:text?'utf8':'json'};
  }
  function step(value:unknown,index:number) {
    if (!object(value)) return {index,value:payload(value)};
    const {type,method,kind,phase,itemId,callId,seq,tool,exitCode,failed,status,...details}=value;
    return {index,type,method,kind,phase,itemId,callId,seq,tool,exitCode,failed,status,
      ...Object.fromEntries(Object.entries(details).map(([k,v])=>[k,payload(v)]))};
  }
  function add(id:string,source:ReviewFiles) {
    const read=(name:string)=>JSON.parse(Buffer.from(source[name],'base64').toString());
    const index=read(id+'-index.json');
    const raw=read(index.trace);
    for (const doc of index.documents) for (const key of ['file','extracted']) {
      const name=doc[key];
      if (!name) continue;
      if (!Object.hasOwn(source,name)) throw new CoreError('INVALID_RECORD','Missing source document.');
      doc[key]=publish(name,source[name]);
    }
    const commands=raw.commands.map(step);
    const timeline=raw.timeline?.map(step);
    const failures:object[]=[];
    for (const [section,items] of Object.entries({commands,timeline,events:raw.events}))
      for (const [index,item] of (items??[]).entries()) if (item?.failed===true||item?.status==='failed'||
          typeof item?.exitCode==='number' && item.exitCode!==0)
        failures.push({section,index,itemId:item.itemId??item.callId,exitCode:item.exitCode});
    files[index.trace]=Buffer.from(JSON.stringify({...raw,timeline,commands,
      response:raw.response===undefined?undefined:payload(raw.response)},null,2)).toString('base64');
    Object.assign(files,materialIndex(id,{...index,failures,steps:(timeline??raw.events).map((event:unknown,index:number)=>{
      const {type,method,kind,phase,itemId,callId,tool,exitCode}=object(event)?event:{};
      return {index,type,method,kind,phase,itemId,callId,tool,exitCode};
    })}));
  }
  return {add,payload,payloadBytes:(value:string,index:number)=>({file:publish('task-'+index+'.bin',value)})};
}

// Keep role-specific observations (especially corrections) out of peer views.
export function indexedObservations(data:object,files:ReviewFiles) {
  if (!('evidence' in data) || !Array.isArray(data.evidence)) return {data,files};
  const evidence=data.evidence.map(({id})=>({id,observation:'evidence/observations-index.json'}));
  return {data:{...data,evidence},files:{...files,...materialIndex('observations',{evidence:data.evidence})}};
}

export function changedLines(before:string|null,after:string) {
  const a=before===null?[]:before.split('\n'),b=after.split('\n');
  let start=0,end=0;
  while (start<a.length && start<b.length && a[start]===b[start]) start++;
  while (end<a.length-start && end<b.length-start && a[a.length-end-1]===b[b.length-end-1]) end++;
  return {line:start+1,removed:a.length-start-end,added:b.length-start-end};
}
