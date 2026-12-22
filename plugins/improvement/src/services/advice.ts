import {materialInstructions} from './instructions.js';
import { CoreError, type RoleAttempt,type Command, type ExplorationResult } from '../contracts.js';
import {fingerprint as hash} from '@wombat/runtime';
import {checkReply,object,digest,roleView,type StructuredCall,type CallContext} from '@wombat/runtime';

type Submission=Extract<Command,{action:'exploration_submit'}>;
type Handoff=NonNullable<ExplorationResult['handoff']>;
const conflict=()=>new CoreError('CHANGE_CONFLICT','The selected advice request or evidence changed.');

export class AwaitingAdvice extends Error {
  constructor(readonly handoff:Handoff,readonly invalid=false) {super('Current session advice required.');}
}

export function submitted(report:ExplorationResult,request:Submission) {
  const prior=report.batches.flatMap(round=>round.calls).find(item=>item.attemptId===request.handoffId);
  if (prior) {
    if (prior.source!=='current'||prior.role!==request.role||prior.outputSha256!==hash(request.result)) throw conflict();
    return true;
  }
  if (report.status!=='awaiting_proposal'||request.handoffId!==report.handoff?.handoffId||
      request.role!==report.handoff.role) throw conflict();
  return false;
}

export function sessionSource(budget:AdviceInput['budget'],role:Handoff['role']) {
  return budget.currentRoles?.includes(role)?'current':budget.improverSource??'isolated';
}
export type AdviceInput={
  baseline?:ExplorationResult['baseline'];
  proposalId?:string;planId?:string;
  budget:Pick<ExplorationResult['budget'],'improverSource'|'currentRoles'>;
};
export type AdviceCall=(project:string,input:AdviceInput,submission?:Pick<Submission,'handoffId'|'role'|'result'>)=>
  <T>(context:CallContext|Pick<CallContext,'materials'|'ownerAttemptId'>,attempts:RoleAttempt[],role:string,
    data:object,batch:number,accept:(value:unknown)=>T|undefined)=>Promise<T|undefined>;

export interface HandoffFiles {
  handoff(project:string,id:string,input:string,baseline:string,files:Record<string,string>,verify:boolean,contract:string):{inputPath:string;baselinePath:string;contractPath:string};
}
export type AdvicePorts={handoff?:HandoffFiles;call?:StructuredCall};
export const methodAdvice=({handoff:io,call:advise}:AdvicePorts,{instructions,instructionPrefixes}:Pick<import('../improver.js').Improver,'instructions'|'instructionPrefixes'>):AdviceCall=>(project,report,submission)=>{
  let pending=submission;
  return async (context,attempts,role,data,batch,accept)=>{
    if (!instructions) throw new CoreError('CAPABILITY_UNAVAILABLE','Missing session instructions.');
    const contract=instructions(role,structuredClone(data));
    const source=sessionSource(report.budget,role);
    if (source!=='current') {
      if (!advise || !('agent' in context)) throw new CoreError('CAPABILITY_UNAVAILABLE','Missing isolated proposal session.');
      const prefix=instructionPrefixes?.find(text=>contract.startsWith(text+'\n\n'));
      return advise({...context,maxAttempts:2,instructionPrefix:prefix,materialInstructions,retryAfterTimeout:!!context.ownerAttemptId,recordReads:!!context.ownerAttemptId},attempts,role,data,contract,accept);
    }
    const {files,materials}=roleView(context.materials??{});
    const contractSha256=digest(contract);
    const input=JSON.stringify({role,projectSha256:digest(project),contract:{sha256:contractSha256,path:'../'+contractSha256+'/contract.md'},data,baseline:report.baseline,proposalId:report.proposalId,planId:report.planId,batch,materials});
    const handoffId=digest(input);
    if (pending && (pending.role!==role||pending.handoffId!==handoffId)) throw conflict();
    if (!io) throw new CoreError('CAPABILITY_UNAVAILABLE','Missing current-session handoff.');
    const paths=io.handoff(project,handoffId,input,JSON.stringify(report.baseline??{proposalId:report.proposalId}),files,!!pending,contract);
    const handoff={handoffId,role,contractSha256,...paths} as const;
    if (!pending) throw new AwaitingAdvice(handoff);
    const checked=object(pending.result)&&Object.hasOwn(pending.result,'hostReply')?
      checkReply(pending.result.hostReply,role,handoffId,contractSha256,[handoffId]):undefined;
    const result=accept(checked?checked.result:pending.result);
    if (result===undefined) throw new AwaitingAdvice(handoff,true);
    attempts.push({role,ownerAttemptId:context.ownerAttemptId,attemptId:handoffId,inputSha256:handoffId,outputSha256:hash(pending.result),
      source:'current',status:'accepted',...checked?{host:hostSource(checked.provenance)}:{}});
    pending=undefined;
    return result;
  };
};
function hostSource({actor,inheritance,delegation,contractSha256,evidence,gaps}:ReturnType<typeof checkReply>['provenance']){
  return {actor,inheritance,delegation,contractSha256,evidence,gaps};
}
