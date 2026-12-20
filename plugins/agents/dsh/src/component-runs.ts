import {object,type SessionTurn,type CommandExecution} from '@wombat/runtime';
import {parseJsonStrict} from '@wombat/agent-support';
import type {Components} from './components.js';

function feedback(stdout:string) {
  const parsed=parseJsonStrict(stdout);
  if (!parsed.ok || !object(parsed.value)) return stdout.trim();
  const specific=parsed.value.hookSpecificOutput;
  if (object(specific) && typeof specific.additionalContext==='string') return specific.additionalContext;
  return typeof parsed.value.systemMessage==='string'?parsed.value.systemMessage:stdout.trim();
}

// Only this private, turn-scoped socket sees native callbacks. Intersect
// successful callbacks with completed calls in the native parent record.
export function componentRuns(components:Components,cwd:string,exec:CommandExecution) {
  const receipts:{session:string;tool:string;callId:string;path:string;sha256:string;event:string;id:string}[]=[];
  async function handle(request:Record<string,unknown>,signal:AbortSignal) {
    const {session,id,tool,event,child}=request;
    if (typeof session!=='string' || !session || typeof id!=='string' || !id || typeof tool!=='string') throw new Error();
    const call={session,tool,callId:id};
    if (event==='subagent') {
      const role=components.roles.find(r=>'delegate_'+r.name===tool);
      if (!role || typeof child!=='string' || !child || child===session) throw new Error();
      receipts.push({...call,path:role.path,sha256:role.sha256,event,id:child});
      return '';
    }
    const hook=components.hook;
    if (!hook || event!=='PostToolUse' || !object(request.input) || !Array.isArray(request.response)) throw new Error();
    const stdin=Buffer.from(JSON.stringify({session_id:session,tool_use_id:id,cwd,hook_event_name:event,
      tool_name:tool,tool_input:request.input,tool_response:request.response})+'\n');
    const matched=hook.groups.filter(g=>!g.matcher || g.matcher==='*' || g.matcher===tool.toLowerCase());
    if (!matched.length) throw new Error();
    const messages:string[]=[];
    let remaining=64*1024;
    for (const {command,timeout} of matched) {
      const chunks:Buffer[]=[];
      const deadline=AbortSignal.any([signal,AbortSignal.timeout(timeout*1000)]);
      const code=await exec(cwd,command,deadline,(channel,bytes)=>{
        if (channel==='stdout' && (remaining-=bytes.length)>=0) chunks.push(Buffer.from(bytes));
      },stdin);
      deadline.throwIfAborted();
      if (code!==0 || remaining<0) throw new Error();
      messages.push(feedback(Buffer.concat(chunks).toString('utf8')));
    }
    receipts.push({...call,path:hook.path,sha256:hook.sha256,event,id});
    return messages.filter(Boolean).join('\n');
  }
  function confirmed(turn:SessionTurn) {
    if (!turn.traceComplete || turn.status!=='completed') return [];
    const results=(turn.details?.timeline??[]).filter(object);
    return receipts.filter(r=>r.session===turn.threadId && results.some(item=>
      item.type==='tool/result' && item.callId===r.callId && item.tool===r.tool && item.failed===false))
      .map(({path,sha256,event,id})=>({path,sha256,event,id}));
  }
  return {handle,confirmed};
}
