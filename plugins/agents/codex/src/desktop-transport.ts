import {createConnection} from 'node:net';
import {probeCommand} from '@wombat/agent-support';
import {desktopCodex,loginMode} from './login.js';
import type {CodexOptions} from './process.js';

// The desktop transport is outside the task sandbox. Never give the task
// itself a network grant, the parent environment or a proxy configuration.
const defaults=['localhost','127.0.0.1','::1'];
function localProxy(text:string){
  const values=new Map<string,string>();
  const bypass=new Set(defaults);
  for(const line of text.split(/\r?\n/)){
    const entry=/^\s*(\w+) : (.+)$/.exec(line);
    if(!entry)continue;
    const [,key,value]=entry;
    if(/^\d+$/.test(key)){
      // The native desktop service uses qualified hosts. Keep local host
      // exceptions and translate wildcard suffixes for NO_PROXY.
      if(value==='<local>')continue;
      if(!/^(?:\*\.)?[\w.:-]+(?:\/\d{1,3})?$/.test(value))return;
      bypass.add(value.replace(/^\*\./,'.'));
    }else{
      if(values.has(key))return;
      values.set(key,value);
    }
  }
  if(values.get('HTTPSEnable')!=='1'||values.get('ProxyAutoConfigEnable')==='1'||
     values.get('ProxyAutoDiscoveryEnable')==='1'||values.has('HTTPSUser'))return;
  const host=values.get('HTTPSProxy'),raw=values.get('HTTPSPort');
  if((host!=='127.0.0.1'&&host!=='::1')||!raw||!/^[1-9]\d{0,4}$/.test(raw)||Number(raw)>65535)return;
  const url='http://'+(host==='::1'?'[::1]':host)+':'+raw;
  const http=values.get('HTTPEnable')==='1'&&values.get('HTTPProxy')===host&&values.get('HTTPPort')===raw;
  return {host,port:Number(raw),env:{HTTPS_PROXY:url,...http?{HTTP_PROXY:url}:{},NO_PROXY:[...bypass].join(',')}};
}

// Only an active, explicitly configured loopback listener is eligible.
// Never guess a port, query remote hosts, fetch PACs or persist settings.
export async function desktopTransport(options:CodexOptions,signal:AbortSignal):Promise<CodexOptions>{
  const {env,cwd,codexBinaryPath}=options;
  if(process.platform!=='darwin'||!cwd||!env||codexBinaryPath!==desktopCodex||loginMode(codexBinaryPath)!=='native'||
    Object.keys(env).some(k=>/^(?:http|https|all|no)_proxy$/i.test(k)))return options;
  signal.throwIfAborted();
  try{
    const result=await probeCommand('System proxy','/usr/sbin/scutil',['--proxy'],cwd,{},signal,1000);
    const proxy=result.exitCode===0&&localProxy(result.stdout);
    if(!proxy)return options;
    signal.throwIfAborted();
    const active=await new Promise<boolean>(resolve=>{
      const socket=createConnection({host:proxy.host,port:proxy.port,signal});
      const finish=(ready:boolean)=>{socket.destroy();resolve(ready);};
      socket.once('connect',()=>finish(true));
      socket.once('error',()=>finish(false));
      socket.setTimeout(300,()=>finish(false));
    });
    signal.throwIfAborted();
    if(active)return {...options,env:{...env,...proxy.env}};
  }catch{
    // Missing system settings are not evidence of a configured proxy.
    signal.throwIfAborted();
  }
  return options;
}
