// Trusted Headless plugin. Frozen role text is read as data, never as a
// Cordis expression or executable module. Commands stay in Local Environment.
export const componentPlugin = String.raw`
import {readFileSync} from 'node:fs';
import {createConnection} from 'node:net';
export const inject=['tools','subagents'];

export function apply(ctx,{socket}) {
  const {roles,matchers}=JSON.parse(readFileSync(new URL('./components.json',import.meta.url),'utf8'));
  async function notify(exec,fields) {
    const client=createConnection({path:socket,signal:exec.signal});
    try {
      const request={session:exec.agent.id,id:exec.callId,tool:exec.name,...fields};
      client.write(JSON.stringify(request)+'\n');
      let response='';
      client.setEncoding('utf8');
      for await(const chunk of client) response+=chunk;
      const [kind,text]=JSON.parse(response);
      if (kind!=='component') throw new Error('Component execution failed');
      return text;
    } finally {client.destroy();}
  }

  if (matchers.length) ctx.on('tools/post-execute',async(exec,result,next)=>{
    const decision=await next();
    if (decision.kind!=='accept' || result.isError || !exec.agent || exec.parent ||
        !matchers.includes('*') && !matchers.includes(exec.name.toLowerCase())) return decision;
    const feedback=await notify(exec,{event:'PostToolUse',input:exec.arguments,response:result.content});
    if (!feedback) return decision;
    if ('value' in decision) throw new Error('Cannot replace transformed tool output');
    return {...decision,content:[...decision.content??result.content,{type:'text',text:feedback}]};
  });

  for (const role of roles) {
    const name='delegate_'+role.name;
    ctx.effect(()=>ctx.tools.register({
      name,host:'independent',description:role.description+' Starts an independent '+role.name+' subagent and waits for its final response.',
      parameters:{prompt:{type:'string',required:true,description:'Self-contained task and input paths.'}},
      output:{schema:{type:'string'},render:(_,text)=>[{type:'text',text}]},
      async execute({prompt},exec) {
        if (!exec.agent || exec.parent || !prompt.trim()) throw new Error('Direct delegation required');
        const child=await ctx.subagents.startActivation({
          parent:exec.agent,provider:'spawn',maxDepth:1,label:role.name,
          delivery:'caller',signal:exec.signal,
          prompt:[{type:'text',text:role.instructions+'\n\nAssignment:\n'+prompt}],
        });
        const stop=()=>{void child.dispose().catch(()=>{});};
        exec.signal.addEventListener('abort',stop,{once:true});
        try {
          exec.signal.throwIfAborted();
          const result=await child.result;
          const text=result.output.filter(x=>x.type==='text').map(x=>x.text).join('\n');
          if (result.stopReason!=='completed' || !text.trim()) throw new Error('Subagent did not complete');
          await notify(exec,{event:'subagent',child:child.childId});
          return text;
        } finally {
          exec.signal.removeEventListener('abort',stop);
          await child.dispose();
        }
      },
    }));
  }
}
`;
