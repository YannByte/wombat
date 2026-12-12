import {randomUUID} from 'node:crypto';
import {lstatSync,readdirSync} from 'node:fs';
import path from 'node:path';
import {CoreError,validateHarnessResult,type AgentStepResult} from '@wombat/protocol';
import {atomicWrite,digest,readRegular,storageError,withWorkspaceLock} from '../infra/workspace-files.js';
import {uuid} from '../domains/evaluation/index.js';

export type State={
  host:string;model:string;input?:string;claim?:{id:string;pid?:number;parameters:string};result:AgentStepResult;
  pins:Record<string,string>;nextSuite?:string;summary?:Record<string,number>;
};
type Entry={version:1;nodeId:string;parentId:string|null;timestamp:string;kind:'step'|'summary'|'claim';payload:State};
export const conflict=()=>new CoreError('CHANGE_CONFLICT','Review the latest session and approval.');
const limit=16*1024*1024;
export function sessions(root:string) {
  return readdirSync(path.join(root,'sessions'),{withFileTypes:true}).filter(f=>f.isFile()&&f.name.endsWith('.jsonl'))
    .map(f=>f.name.slice(0,-6)).filter(id=>uuid.test(id)).sort().slice(0,64);
}

export function session(root:string,project:string,id?:string,branch?:string) {
  const sessionId=id??randomUUID();
  if (!uuid.test(sessionId)) throw conflict();
  const file=path.join(root,'sessions',sessionId+'.jsonl');
  const read=()=>{
    if(!lstatSync(file,{throwIfNoEntry:false})) return '';
    const {text,mode}=readRegular(file,limit);
    if (!text.endsWith('\n') || process.platform!=='win32'&&mode!==0o600) throw storageError();
    return text;
  };
  let original=read();
  if (!!id!==!!original) throw conflict();
  const entries=new Map<string,Entry>();
  let last:Entry|undefined;
  try {
    for(const line of original.split('\n').slice(0,-1)) {
      const {sha256,...record}=JSON.parse(line);
      const entry=record as Entry;
      const result=entry.payload.result;
      if ((entry.kind==='claim')!==!!entry.payload.claim ||
          (entry.payload.claim?.pid!==undefined && (!Number.isSafeInteger(entry.payload.claim.pid)||entry.payload.claim.pid<1)) ||
          digest(JSON.stringify(entry))!==sha256 || entry.version!==1 || !uuid.test(entry.nodeId) ||
          entries.has(entry.nodeId) || (entry.parentId===null?entries.size>0:!entries.has(entry.parentId)) ||
          !validateHarnessResult(result) || result.kind!=='agent'||result.nodeId!==entry.nodeId ||
          result.sessionId!==sessionId||result.project!==project) throw storageError();
      entries.set(entry.nodeId,entry);
      last=entry;
    }
  } catch {throw storageError();}
  let parent=branch?entries.get(branch):last;
  if (branch&&(!parent||parent.kind==='claim'||parent.payload.result.status!=='completed')) throw conflict();
  const history:State[]=[];
  for(let e=parent;e;e=e.parentId?entries.get(e.parentId):undefined) {
    history.unshift(e.payload);
    if (e.kind==='summary') break;
  }
  function append(kind:Entry['kind'],state:State) {
    const result={...state.result,sessionId,nodeId:randomUUID()};
    if(!validateHarnessResult(result)) throw storageError();
    const entry:Entry={version:1,nodeId:result.nodeId,parentId:parent?.nodeId??null,timestamp:new Date().toISOString(),
      kind,payload:{...state,result}};
    const text=original+JSON.stringify({...entry,sha256:digest(JSON.stringify(entry))})+'\n';
    if(Buffer.byteLength(text)>limit) throw new CoreError('RESOURCE_LIMIT','Start another session.');
    withWorkspaceLock(file,()=>{
      if (read()!==original) throw conflict();
      atomicWrite(file,text,0o600);
    },true);
    original=text;
    parent=entry;
    return result;
  }
  return {sessionId,history,append,previous:parent?.payload};
}
