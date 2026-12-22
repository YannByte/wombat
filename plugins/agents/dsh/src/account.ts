import {spawn} from 'node:child_process';
import {existsSync,lstatSync,mkdirSync,realpathSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import path from 'node:path';
import {CoreError} from '@wombat/runtime/contracts';
import type {ModelList} from '@wombat/workspace/contracts';
import {object} from '@wombat/runtime';
import {verifyNative,stopProcess} from '@wombat/agent-support';
import {accountHost} from './account-plugins.js';
import {desktopDsh,resolveDshExecutable} from './launcher.js';
import {prepareDshHome,trustedGateway} from './isolation.js';
import {runSimpleCommand} from './process.js';

const unavailable=()=>new CoreError('MODEL_UNAVAILABLE','Native DSH account service unavailable.');
const app='/Applications/DeepSeek Harness.app';
const source=()=>path.join(process.env.DSH_HOME||path.join(homedir(),'.dsh'),'.credentials.yaml');

async function host(binary:string,home:string,signal:AbortSignal,config:object) {
  if(binary!==desktopDsh) throw new CoreError('ISOLATION_UNCONFIRMED','Local sign-in requires the signed DSH desktop launcher.');
  await verifyNative(app,'NAN929V4UM','com.deepseek.dsh',signal);
  const file=source();
  if (!existsSync(file)) throw new CoreError('LOGIN_REQUIRED','DSH is signed out.');
  const stat=lstatSync(file);
  if (!stat.isFile() || stat.uid!==process.getuid?.() || realpathSync(file)!==file || (stat.mode&0o077)!==0)
    throw new CoreError('ISOLATION_UNCONFIRMED','Unsafe DSH account store.');
  const dir=path.join(home,'socket' in config?'account':'catalog');
  mkdirSync(dir,{mode:0o700});
  const {env,dshHome}=prepareDshHome(dir);
  const name=path.join(dir,'host.mjs');
  writeFileSync(name,accountHost,{mode:0o600,flag:'wx'});
  const rows=[
    {id:'credentials',disabled:false,config:{path:file,watch:false}},
    {id:'authorization',disabled:false},{id:'deepseek-account',disabled:false},
    {id:'headless-runner',disabled:true},
    {insert:[{id:'wombat-model',name,config}]},
  ];
  writeFileSync(path.join(dshHome,'cordis.patch.yml'),JSON.stringify(rows),{mode:0o600,flag:'wx'});
  const profile='(version 1)(allow default)(deny file-write* (subpath '+JSON.stringify(path.dirname(file))+'))';
  return {dir,env,args:['-p',profile,binary,'headless','probe']};
}

async function query(home:string,signal:AbortSignal,catalog:boolean) {
  if (!existsSync(source())) return {login:'signed_out' as const,models:[]};
  const {dir,env,args}=await host(resolveDshExecutable(),home,signal,{catalog});
  const {stdout,exitCode}=await runSimpleCommand('/usr/bin/sandbox-exec',args,dir,env,signal);
  if (exitCode!==0) throw unavailable();
  let result:unknown;
  try { result=JSON.parse(stdout); } catch { throw unavailable(); }
  if(!object(result) || (result.login!=='signed_in' && result.login!=='signed_out')) throw unavailable();
  const models:ModelList['models']=[];
  if (catalog && result.login==='signed_in') {
    if(!Array.isArray(result.models)||result.models.length>1024) throw unavailable();
    for(const row of result.models) {
      if (!object(row) || typeof row.id!=='string' || !/^[a-z0-9][a-z0-9._:-]{0,127}$/i.test(row.id) ||
          !Array.isArray(row.efforts) || row.efforts.length>32 ||
          row.efforts.some(e=>typeof e!=='string' || !/^[a-z0-9_-]{1,32}$/.test(e))) throw unavailable();
      models.push({model:'deepseek-account/'+row.id,efforts:row.efforts,fast:'unsupported'});
    }
  }
  return {login:result.login==='signed_in'?'signed_in' as const:'signed_out' as const,models};
}

export async function dshLogin(home:string,_cwd:string,signal:AbortSignal) {
  if(process.env.WOMBAT_DSH_MODEL_GATEWAY) {trustedGateway();return 'gateway' as const;}
  return (await query(home,signal,false)).login;
}
export async function accountModels(home:string,signal:AbortSignal) {
  const result=await query(home,signal,true);
  if(result.login!=='signed_in') throw new CoreError('LOGIN_REQUIRED','Sign in through the DSH desktop app.');
  return result.models;
}

// The socket lives in the private per-turn directory owned by withShell.
// Never grant the task or the trial DSH process access to the login file.
export async function withAccount<T>(binary:string,home:string,model:string,socket:string,signal:AbortSignal,run:()=>Promise<T>) {
  const {dir,env,args}=await host(binary,home,signal,{model,socket});
  signal.throwIfAborted();
  const child=spawn('/usr/bin/sandbox-exec',args,{cwd:dir,env,detached:true,stdio:'pipe'});
  const closed=new Promise<void>(resolve=>child.once('close',()=>resolve()));
  const stop=()=>stopProcess(child);
  child.stdin.on('error',stop);
  signal.addEventListener('abort',stop,{once:true});
  let bytes=0;
  child.stderr.on('data',chunk=>{if((bytes+=chunk.length)>262144) stop();});
  try {
    await new Promise<void>((resolve,reject)=>{
      const fail=()=>reject(unavailable());
      const timer=setTimeout(()=>{stop();fail();},20000);
      child.on('error',fail);
      child.once('close',()=>{clearTimeout(timer);fail();});
      let text='';
      child.stdout.on('data',chunk=>{
        text+=chunk;
        if(text==='ready\n'){clearTimeout(timer);resolve();}
        else if(text.length>64) stop();
      });
    });
    signal.throwIfAborted();
    return await run();
  } finally {
    signal.removeEventListener('abort',stop);
    stop();
    await closed;
  }
}
