import {CoreError,type AgentList,type ModelList} from '@wombat/protocol/contracts';
import type {Probe} from '@wombat/runtime';
import type {AgentCapabilities} from './types.js';

function failure(error:unknown,signal:AbortSignal) {
  if (signal.aborted) throw new CoreError('CANCELLED','Agent discovery cancelled.');
  if (error instanceof CoreError) return error.code;
  throw error;
}

export async function listAgents(products:readonly AgentCapabilities[],probe:Probe,signal:AbortSignal):Promise<AgentList> {
  const agents=await Promise.all(products.map(async product=>{
    const item:AgentList['agents'][number]={agent:product.id,availability:'unknown',capabilities:{
      harness:!!product.static,trace:!!product.source,models:!!product.models,
      execution:!!product.sessions,readOnly:!!product.readOnly,skill:!!product.skill,
    }};
    const version=product.version;
    if (!version) return {...item,gap:'VERSION_PROBE_UNAVAILABLE'};
    try {
      item.version=await probe((home,cwd)=>version(home,cwd,signal));
      item.availability='available';
    } catch (error) {
      item.gap=failure(error,signal);
      if (item.gap==='AGENT_UNAVAILABLE') item.availability='unavailable';
    }
    if (product.login && item.availability==='available') {
      try { item.login=await probe((home,cwd)=>product.login!(home,cwd,signal)); }
      catch (error) {
        if (signal.aborted) throw new CoreError('CANCELLED','Login probe cancelled.');
        item.login='unknown';
        item.gap=error instanceof CoreError?error.code:'LOGIN_UNCONFIRMED';
      }
    }
    return item;
  }));
  return {kind:'agents',agents};
}

export async function modelsFor(product:AgentCapabilities,probe:Probe,signal:AbortSignal):Promise<ModelList> {
  const result:ModelList={kind:'models',agent:product.id,models:[]};
  const list=product.models;
  if (!list) return {...result,gap:'MODEL_DISCOVERY_UNAVAILABLE'};
  try {
    result.models=await probe((home,cwd)=>list(home,cwd,signal));
    if (!result.models.length) result.gap='NO_MODELS_AVAILABLE';
  } catch (error) { result.gap=failure(error,signal); }
  return result;
}
