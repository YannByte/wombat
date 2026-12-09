import path from 'node:path';
import {CoreError} from '../errors.js';
import type {QueryOptions} from '../client.js';
import type {Response} from '../generated/doctor-response.js';
import {discoverWombatSkill} from './codex/skills.js';
import {nativeVersion,type CodexOptions} from './codex/process.js';
import {skillCapabilities,skillMarketplace,skillRuntimeChecks} from './skill-runtime.js';
import packageMetadata from '../../package.json' with {type:'json'};
/** Read-only checks, bounded independently; failures never hide usable stages. */
export async function checkInstallation(project:string,q:QueryOptions={},options:CodexOptions={}):Promise<Response> {
  if(!path.isAbsolute(project)||project.length>4096) throw new CoreError('INVALID_ARGUMENT','Invalid installation check scope');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
  const query={...q,signal:AbortSignal.any([q.signal??new AbortController().signal,controller.signal])};
  try {
    const discoveryTask=discoverWombatSkill(project,query,options);
    const runtimeTask=discoveryTask.then(discovery=>skillRuntimeChecks(discovery,query));
    const results=await Promise.allSettled([
      nativeVersion(query,options),
      skillMarketplace(),
      discoveryTask,
      runtimeTask,
    ]);
    if(q.signal?.aborted)throw new CoreError('CANCELLED','Cancelled');
    const [version,marketplace,skills,runtime]=results,errorCodes:string[]=[];
    const failure=(r:PromiseRejectedResult)=>r.reason instanceof CoreError?(r.reason.code==='CANCELLED'&&controller.signal.aborted?'SETUP_TIMEOUT':r.reason.code):'SETUP_UNAVAILABLE';
    if(marketplace.status==='rejected')errorCodes.push(failure(marketplace));if(version.status==='rejected')errorCodes.push(failure(version));if(skills.status==='rejected')errorCodes.push(failure(skills));
    const discovery=skills.status==='fulfilled'?skills.value:{status:'unavailable' as const,instances:[],errorCode:failure(skills)};
    if(discovery.errorCode)errorCodes.push(discovery.errorCode);
    const runtimeChecks:Response['runtimeChecks']=runtime.status==='fulfilled'?runtime.value:[];
    if(runtime.status==='rejected')errorCodes.push(failure(runtime));
    for(const check of runtimeChecks)if(check.errorCode)errorCodes.push(check.errorCode);
    return {outputVersion:2,checkedAt:new Date().toISOString(),project,nativeVersion:version.status==='fulfilled'?version.value:null,discovery,runtimeCapabilities:[...skillCapabilities],runtimeVersion:packageMetadata.version,runtimeChecks,marketplacePath:marketplace.status==='fulfilled'?marketplace.value:null,errorCodes:[...new Set(errorCodes)]};
  } finally {clearTimeout(timer);}
}
