import {CoreError} from '@wombat/runtime/contracts';
import {object} from '@wombat/workspace';
import {digest} from '@wombat/runtime';
import type {NativeCommand,SessionTurn} from '@wombat/runtime';
import path from 'node:path';
import type {NativeTurn} from './isolated-session.js';

function commandText(item: Record<string, unknown>, cwd: string): string | undefined {
  if (item.cwd !== cwd || typeof item.command !== 'string' || !item.command || item.command.length > 8192) return undefined;
  const raw = item.command.trim();
  if (!Array.isArray(item.commandActions) || item.commandActions.length !== 1 || !object(item.commandActions[0])) return raw;
  const declared = item.commandActions[0].command;
  if (typeof declared !== 'string' || /[\r\n']/.test(declared)) return raw;
  // A single parsed action can identify the original shell command only if its full wrapper also matches.
  const wrapped = /^\/(?:[a-z/]+\/)?(?:bash|sh|zsh) -(?:l)?c (.*)$/s.exec(raw)?.[1];
  return wrapped === "'" + declared + "'" ? declared.trim() : raw;
}

export function transportFailure(code:NativeTurn['failure']):SessionTurn['transportFailure']{
  if(code==='responseStreamDisconnected')return 'MODEL_STREAM_DISCONNECTED';
  if(code==='httpConnectionFailed'||code==='responseStreamConnectionFailed')return 'MODEL_CONNECTION_FAILED';
}

export function transcript(turn:NativeTurn,cwd:string,restricted:boolean,allowCommands:boolean):SessionTurn {
  const commands: NativeCommand[] = [];
  const events: SessionTurn['events'] = [];
  const timeline:unknown[]=[];
  const details: NonNullable<SessionTurn['details']> = {commands:[],timeline};
  const reads:NonNullable<SessionTurn['reads']>=[];
  const messages:{phase:unknown;text:unknown}[]=[];
  let traceComplete=turn.status==='completed', observationComplete=traceComplete;
  for (const { method, params } of turn.events) {
    if (!object(params) || !object(params.item) || typeof params.item.id !== 'string' || params.item.id.length > 128) {
      if (restricted) throw new CoreError('ROLE_UNEXPECTED_EVENT','Unverified operation in a read-only session.');
      traceComplete=observationComplete=false;
      continue;
    }
    const itemId = params.item.id;
    const { item } = params;
    if (item.type==='agentMessage' || item.type==='fileChange' || item.type==='plan') timeline.push({method,item});
    if (item.type==='agentMessage' && method==='item/completed') messages.push({phase:item.phase,text:item.text});
    if (!['userMessage','agentMessage','reasoning','plan'].some(type=>type===item.type)) {
      observationComplete=false;
      if (restricted && !(allowCommands && item.type==='commandExecution'))
        throw new CoreError('ROLE_UNEXPECTED_EVENT','Unexpected operation in a read-only session.');
    }
    if (method==='item/completed' && item.type==='commandExecution' && item.exitCode===0 &&
        item.status==='completed' && typeof item.aggregatedOutput==='string' && Array.isArray(item.commandActions)) {
      for (const action of item.commandActions) if (object(action) && action.type==='read' && typeof action.path==='string')
        reads.push({itemId,path:path.resolve(cwd,action.path),sha256:digest(item.aggregatedOutput.trimEnd())});
    }
    const phase = method === 'item/started' ? 'started' : 'finished';
    if (item.type === 'fileChange') events.push({itemId,phase,kind:'fileChange'});
    if (item.type==='collabAgentToolCall' || item.type==='subAgentActivity') {
      timeline.push({method,item});
      continue;
    }
    if (item.type !== 'commandExecution') {
      if (!['userMessage', 'agentMessage', 'reasoning', 'plan', 'fileChange'].some(kind => kind === item.type)) traceComplete = false;
      continue;
    }
    const raw=typeof item.command==='string'?item.command:'';
    timeline.push({method,itemId,command:raw,status:item.status,exitCode:item.exitCode});
    if (phase==='finished') details.commands.push({itemId,command:raw,
      output:typeof item.aggregatedOutput==='string' ? item.aggregatedOutput : ''});
    const command = commandText(item, cwd);
    if (!command) { traceComplete = false; continue; }
    const exitCode = phase === 'finished' && Number.isSafeInteger(item.exitCode) &&
      ['completed', 'failed'].some(status => status === item.status) ? Number(item.exitCode) : undefined;
    const event = { itemId, commandSha256: digest(command), phase, exitCode } satisfies NativeCommand;
    commands.push(event);
    const tool = /^(?:python3?|node|bash|sh|git|cat|ls|rg|grep|find|sed|awk|head|tail|wc|npm|pnpm|pytest|make)(?=\s|$)/.exec(command)?.[0];
    events.push({...event,kind:'command',tool,durationMs:Number.isSafeInteger(item.durationMs) &&
      Number(item.durationMs)>=0 ? Number(item.durationMs) : undefined});
  }
  // Phases belong to the native protocol. Never parse progress as an answer
  // or select between competing answers based on which one looks like JSON.
  let response=messages.findLast(m=>typeof m.text==='string')?.text;
  let {status,reason}=turn;
  if (restricted && !allowCommands) {
    const answers=messages.filter(m=>m.phase!=='commentary'&&m.phase!=='partial_answer');
    const [only]=answers;
    const valid=answers.length===1&&(only.phase==='final_answer'||only.phase==null&&messages.length===1);
    response=status==='completed'&&valid?only.text:undefined;
    // Preserve observed usage and an existing interruption even on rejection.
    if(status==='completed'&&typeof response!=='string'){
      status='failed';
      reason='ROLE_INVALID_OUTPUT';
    }
  }
  const text=typeof response==='string'?response:undefined;
  return {componentRuns:turn.componentRuns,response:text,reads,
    transportFailure:status!=='completed'?transportFailure(turn.failure):undefined,observationComplete:observationComplete&&text!==undefined,
    usage:turn.usage,status,threadId:turn.threadId,turnId:turn.turnId,reason,
    traceComplete:traceComplete&&text!==undefined,commands,events,details};
}
