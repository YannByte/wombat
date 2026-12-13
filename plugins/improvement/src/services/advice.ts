import { CoreError, type RoleAttempt,type Command, type ExplorationResult } from '@wombat/protocol/contracts';
import {fingerprint as hash} from '@wombat/runtime';
import type {CallContext} from '@wombat/runtime';

type Submission=Extract<Command,{action:'exploration_submit'}>;
type Handoff=NonNullable<ExplorationResult['handoff']>;
const conflict=()=>new CoreError('CHANGE_CONFLICT','The selected advice request or evidence changed.');

export class AwaitingAdvice extends Error {
  constructor(readonly handoff:Handoff,readonly invalid=false) {super('Current session advice required.');}
}

export function submitted(report:ExplorationResult,request:Submission) {
  const prior=report.rounds.flatMap(round=>round.attempts).find(item=>item.attemptId===request.handoffId);
  if (prior) {
    if (prior.source!=='current'||prior.role!==request.role||prior.outputSha256!==hash(request.result)) throw conflict();
    return true;
  }
  if (report.status!=='awaiting_proposal'||request.handoffId!==report.handoff?.handoffId||
      request.role!==report.handoff.role) throw conflict();
  return false;
}

export type ProposalInput={
  baseline:ExplorationResult['baseline'];
  budget:Pick<ExplorationResult['budget'],'improverSource'|'composerSource'>;
};
export type Proposer=(project:string,input:ProposalInput,submission?:Submission)=>
  <T>(context:CallContext|Pick<CallContext,'materials'>,attempts:RoleAttempt[],role:'proposer'|'composer',
    data:object,round:number,accept:(value:unknown)=>T|undefined)=>Promise<T|undefined>;
