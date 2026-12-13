import {instructions} from './instructions.js';
import {AwaitingAdvice,type Proposer} from '@wombat/improvement';
import { CoreError } from '@wombat/protocol/shared';
import { digest, fingerprint as hash } from '@wombat/runtime';
import type {StructuredCall} from '@wombat/runtime';
import path from 'node:path';

const conflict=()=>new CoreError('CHANGE_CONFLICT','The selected advice request or evidence changed.');

// Only generated evidence names cross into the local handoff. A submission
// never supplies a path. Rebuild the expected inputs from the verified trial.
export interface HandoffFiles {
  handoff(project:string,id:string,input:string,files:Record<string,string>,verify:boolean):string;
}
export const proposalAdvice=(io:HandoffFiles|undefined,advise?:StructuredCall):Proposer=>(project,report,submission)=>{
  let pending=submission;
  return async (context,attempts,role,data,round,accept)=>{
    const contract=instructions(role,data);
    const source=role==='proposer'?report.budget.improverSource:report.budget.composerSource;
    if (source!=='current') {
      if (!advise || !('agent' in context)) throw new CoreError('CAPABILITY_UNAVAILABLE','Missing isolated proposal session.');
      return advise(context,attempts,role,data,contract,accept);
    }
    const files=context.materials??{};
    const input=JSON.stringify({role,contract,data,baseline:report.baseline,round,
      materials:Object.entries(files).map(([name,value])=>({path:'evidence/'+name,sha256:digest(Buffer.from(value,'base64'))}))});
    const handoffId=digest(input);
    if (pending && (pending.role!==role||pending.handoffId!==handoffId)) throw conflict();
    if (!io) throw new CoreError('CAPABILITY_UNAVAILABLE','Missing current-session handoff.');
    const inputPath=io.handoff(project,handoffId,input,files,!!pending);
    const handoff={handoffId,role,inputPath} as const;
    if (!pending) throw new AwaitingAdvice(handoff);
    const result=accept(pending.result);
    if (result===undefined) throw new AwaitingAdvice(handoff,true);
    attempts.push({role,attemptId:handoffId,inputSha256:handoffId,outputSha256:hash(pending.result),
      source:'current',status:'accepted'});
    pending=undefined;
    return result;
  };
};
