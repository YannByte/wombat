// Native DSH plugins loaded through --patch. The account process has no task
// runner. The trial process has no credential store or external network access.
export const accountHost = String.raw`
import {createServer} from 'node:net';
import {once} from 'node:events';
export const inject=['deepseekAccount','llm'];
const provider='deepseek-account';
const reply=value=>process.stdout.write(JSON.stringify(value)+'\n',()=>process.exit(0));

export async function apply(ctx,{model,socket,catalog}) {
  const state=await ctx.deepseekAccount.getState();
  if(state.status!=='credential-stored') return reply({login:'signed_out'});
  if(!catalog && !socket) return reply({login:'signed_in'});
  const list=await ctx.llm.listModels(provider);
  if(!socket) {
    const models=await Promise.all(list.map(async ({id})=>{
      const {reasoning}=await ctx.llm.resolveModelInfo(provider,id);
      return {id,efforts:reasoning?.efforts?.map(e=>e.id)??[]};
    }));
    return reply({login:'signed_in',models});
  }
  if(!list.some(x=>x.id===model)) return reply({error:'MODEL_UNAVAILABLE'});
  const info=await ctx.llm.resolveModelInfo(provider,model);
  const server=createServer(client=>{
    const cancel=new AbortController();
    client.once('close',()=>cancel.abort());
    client.on('error',()=>client.destroy());
    client.setTimeout(180000,()=>client.destroy());
    let input='',size=0;
    client.setEncoding('utf8').on('data',async function receive(chunk){
      size+=Buffer.byteLength(chunk);
      if(size>16*1024*1024) return client.destroy();
      input+=chunk;
      if(!input.includes('\n')) return;
      client.off('data',receive);
      try {
        const call=JSON.parse(input);
        if(call==='model') return client.end(JSON.stringify(info)+'\n');
        if(call.provider!==provider || call.model!==model) return client.destroy();
        let bytes=0;
        for await(const event of ctx.llm.stream({...call,signal:cancel.signal})) {
          const line=JSON.stringify(event)+'\n';
          if((bytes+=Buffer.byteLength(line))>16*1024*1024) return client.destroy();
          if(!client.write(line)) await once(client,'drain',{signal:cancel.signal});
        }
        client.end();
      } catch {client.destroy();}
    });
  });
  server.maxConnections=2;
  server.listen(socket,()=>process.stdout.write('ready\n'));
  process.stdin.resume();
  process.stdin.on('end',()=>process.exit(0));
}
`;

export const accountClient = String.raw`
import {createConnection} from 'node:net';
export const inject=['llm'];
export function apply(ctx,{socket,model}) {
  const provider='deepseek-account';
  async function* receive(request,signal) {
    const client=createConnection({path:socket,signal});
    try {
      client.setEncoding('utf8');
      client.write(JSON.stringify(request)+'\n');
      let pending='';
      for await(const chunk of client){
        pending+=chunk;
        let end;
        while((end=pending.indexOf('\n'))>=0){
          yield JSON.parse(pending.slice(0,end));
          pending=pending.slice(end+1);
        }
      }
      if(pending) throw Error('Incomplete native model response');
    } finally {client.destroy();}
  }
  async function resolveModel(p,id,signal) {
    if(p!==provider || id!==model) throw Error('Unbound model');
    for await(const info of receive('model',signal)) return info;
    throw Error('Missing model');
  }
  const stream=({signal,...options})=>receive(options,signal);
  ctx.llm.registerAdapter([provider],{
    providerInfo:()=>({id:provider,name:'DeepSeek account'}),
    providerRetryPolicy:()=>undefined,
    imageRequestPricing:()=>undefined,
    listModels:()=>[{id:model,provider,name:model}],
    resolveModel,stream,
    async prepareCall(p,id,signal){return {model:await resolveModel(p,id,signal),stream};}
  });
}
`;
