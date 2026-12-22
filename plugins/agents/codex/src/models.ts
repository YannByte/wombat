import {CoreError} from '@wombat/runtime/contracts';
import type {ModelList} from '@wombat/workspace/contracts';
import {note,object} from '@wombat/runtime';
import type {connectCodex} from './rpc.js';

type Rpc=Pick<Awaited<ReturnType<typeof connectCodex>>,'request'>;
const invalid=()=>new CoreError('NATIVE_PROTOCOL_ERROR','Incomplete or ambiguous model list.');

export async function listModels(rpc:Rpc):Promise<ModelList['models']> {
  const models:ModelList['models']=[];
  const ids=new Set<string>();
  const cursors=new Set<string>();
  let cursor:string|null=null;
  for (let count=0;count<32;count++) {
    const page:unknown=await rpc.request('model/list',{cursor,limit:100});
    if (!object(page)||!Array.isArray(page.data)) throw invalid();
    for (const row of page.data) {
      if (!object(row)||!note(row.model)||row.model!==row.model.trim()||ids.has(row.model)||
          !Array.isArray(row.supportedReasoningEfforts)||row.supportedReasoningEfforts.length>32) throw invalid();
      ids.add(row.model);
      const efforts=row.supportedReasoningEfforts.map((entry:unknown)=>{
        if (!object(entry)||!note(entry.reasoningEffort)) throw invalid();
        return entry.reasoningEffort;
      });
      const tiers=row.serviceTiers;
      if (tiers!==undefined && (!Array.isArray(tiers)||!tiers.every(t=>object(t)&&note(t.id)))) throw invalid();
      const fast=tiers===undefined?'unknown':tiers.some((t:{id:string})=>t.id==='priority')?'supported':'unsupported';
      models.push({model:row.model,efforts,fast});
      if (models.length>1024) throw invalid();
    }
    if (page.nextCursor==null) return models;
    if (typeof page.nextCursor!=='string'||!page.nextCursor||cursors.has(page.nextCursor)) throw invalid();
    cursor=page.nextCursor;
    cursors.add(cursor);
  }
  throw invalid();
}
