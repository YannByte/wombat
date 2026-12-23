import {CoreError} from './contracts.js';
import {object} from './services/object.js';
import {digest} from './services/paths.js';
import {fingerprint} from './services/operation.js';
import type {StoragePort} from './storage.js';

export interface HandoffFiles {
  handoff(project:string,id:string,input:string,baseline:string,files:Record<string,string>,verify:boolean,contract:string):
    {inputPath:string;baselinePath:string;contractPath:string};
}
export interface HostReply {
  handoffId:string;
  role:string;
  inputSha256:string;
  contractSha256:string;
  actor:'current'|'subagent';
  inheritance:'fresh'|'inherited'|'unknown';
  delegation?:'authorized';
  evidence:string[];
  gaps:string[];
  result:unknown;
}
const invalid=()=>new CoreError('INVALID_ARGUMENT','Check the role, evidence and execution source.');
const changed=()=>new CoreError('CHANGE_CONFLICT','The task, evidence or accepted response changed.');

export function checkReply(raw:unknown,role:string,id:string,contractSha256:string,allowed:readonly string[]){
  if(!object(raw)||raw.role!==role||raw.handoffId!==id||raw.inputSha256!==id||raw.contractSha256!==contractSha256)
    throw changed();
  if(raw.actor==='subagent'&&raw.delegation!=='authorized')
    throw new CoreError('AUTHORIZATION_REQUIRED','Obtain permission before delegation.');
  if(raw.actor!=='current'&&raw.actor!=='subagent'||raw.actor==='current'&&raw.delegation!==undefined||
    !['fresh','inherited','unknown'].some(k=>k===raw.inheritance)||
    !Array.isArray(raw.evidence)||!raw.evidence.length||raw.evidence.length>64||
    raw.evidence.some(k=>typeof k!=='string'||!allowed.includes(k))||
    !Array.isArray(raw.gaps)||raw.gaps.length>32||raw.gaps.some(k=>typeof k!=='string'||k.length>512)||
    !Object.hasOwn(raw,'result')||Object.keys(raw).some(key=>!['handoffId','role','inputSha256','contractSha256',
      'actor','inheritance','delegation','evidence','gaps','result'].includes(key)))throw invalid();
  const {result,...provenance}=raw as unknown as HostReply;
  return {result,provenance};
}

// Role owners supply the frozen view, decoder and scoped store. No host opinion is a trial.
export function hostTask<T extends object>(store:StoragePort,files:HandoffFiles,project:string,
  task:{role:string;contract:string;identity:object;data:object;evidence:string[];accept:(value:unknown)=>T|undefined;
    freshSubagent?:boolean;lookup?:boolean;materials?:Record<string,string>},reply?:unknown){
  const {role,contract,identity,data,evidence}=task;
  const contractSha256=digest(contract);
  const conditions=task.freshSubagent?{requiredActor:'subagent',requiredInheritance:'fresh'}:{};
  const input=JSON.stringify({...conditions,role,contractSha256,identitySha256:fingerprint({project,identity}),data,evidence});
  if(Buffer.byteLength(input)>1024*1024)throw new CoreError('RESOURCE_LIMIT','Choose a smaller task.');
  const handoffId=digest(input);
  const ws=store.files.open(project);
  const checked=reply===undefined?undefined:checkReply(reply,role,handoffId,contractSha256,evidence);
  if(checked&&task.freshSubagent&&(checked.provenance.actor!=='subagent'||checked.provenance.inheritance!=='fresh'))throw invalid();
  if(task.lookup&&!store(ws,db=>db.read('host-reply',handoffId)))return {review:undefined,handoff:undefined};
  const paths=files.handoff(project,handoffId,input,JSON.stringify({identitySha256:fingerprint(identity)}),
    task.materials??{},!!checked||!!task.lookup,contract);
  const handoff={...conditions,role,handoffId,inputSha256:handoffId,contractSha256,evidence,...paths};
  const decoded=checked&&task.accept(checked.result);
  if(checked&&!decoded)throw invalid();
  const review=decoded&&checked?{...decoded,...checked.provenance,outputSha256:fingerprint({reply}),independent:false}:undefined;
  if(review&&Buffer.byteLength(JSON.stringify(review))>1024*1024)throw new CoreError('RESOURCE_LIMIT','Reduce the reply.');
  return store(ws,db=>{
    const old=db.read('host-reply',handoffId);
    if(old){
      const entry=old.value;
      if(!object(entry)||entry.version!==1||!object(entry.review)||entry.seal!==fingerprint(entry.review)||
        entry.review.handoffId!==handoffId||entry.review.role!==role||entry.review.contractSha256!==contractSha256||
        task.freshSubagent&&(entry.review.actor!=='subagent'||entry.review.inheritance!=='fresh'||entry.review.delegation!=='authorized')||
        review&&entry.seal!==fingerprint(review))throw changed();
      return {review:entry.review as T & Omit<HostReply,'result'> & {independent:boolean;outputSha256:string}};
    }
    if(!review)return {handoff};
    db.save('host-reply',handoffId,{version:1,review,seal:fingerprint(review)},0);
    return {review};
  });
}
