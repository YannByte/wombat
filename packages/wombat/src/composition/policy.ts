import {CoreError,type OperationInput} from '../contracts.js';
import {checkOperation,enforceLimits,fingerprint,scopeProvider,type Effect,type Limits,type Operation} from '@wombat/runtime';

// Only the trusted launcher supplies limits. Task files and evidence are data.
function limits():Limits {
  const cap=process.env.WOMBAT_MAX_SESSIONS;
  return {
    effects:process.env.WOMBAT_ALLOWED_EFFECTS?.split(',').map(s=>s.trim()),
    models:process.env.WOMBAT_ALLOWED_MODELS?.split(',').map(s=>s.trim()),
    maxSessions:cap===undefined?undefined:/^[1-9][0-9]*$/.test(cap)&&Number.isSafeInteger(Number(cap))?Number(cap):0,
  };
}
export function enforce(name:string,effects:readonly Effect[],bindings?:Parameters<typeof enforceLimits>[3]) {
  enforceLimits(limits(),name,effects,bindings);
}

export function checkPolicy(operation:Operation,request:OperationInput) {
  const exploration='exploration' in request?request.exploration:undefined;
  checkOperation(limits(),operation,request,{
    models:['model' in request?request.model:undefined,'baselineModel' in request?request.baselineModel:undefined,
      'candidateModel' in request?request.candidateModel:undefined,'reviewerModel' in request?request.reviewerModel:undefined,
      'improverModel' in request?request.improverModel:undefined,exploration?.improverModel,
      'reflectorModel' in request?request.reflectorModel:undefined],
    sessions:Math.max('maxSessions' in request?request.maxSessions??0:0,exploration?.maxSessions??0),
  });
}

export const scopeFor=scopeProvider((scope,expected)=>{
  const hash=fingerprint(scope);
  if (expected!==undefined && hash!==expected)
    throw new CoreError('CHANGE_CONFLICT','Execution scope changed. Replan this operation.');
  return hash;
},limits);
