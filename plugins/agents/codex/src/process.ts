import {codexBinary,desktopCodex} from './login.js';
import { CoreError } from '@wombat/runtime/contracts';
import {spawn, type ChildProcessWithoutNullStreams} from 'node:child_process';
type QueryOptions={signal?:AbortSignal};
import { stopProcess, NativeDiagnostics } from '@wombat/agent-support';

export interface CodexOptions { codexBinaryPath?: string; codexTimeoutMs?: number; codexHome?: string; cwd?: string; env?: NodeJS.ProcessEnv }

export function spawnCodex(args: string[], options: CodexOptions, policy?:string): ChildProcessWithoutNullStreams {
  const binary=policy ? desktopCodex : options.codexBinaryPath ?? codexBinary();
  const script=/\.[cm]?[jt]s$/.test(binary);
  const env = options.env ?? process.env;
  return spawn(policy?'/usr/bin/sandbox-exec':script?process.execPath:binary, policy?['-p',policy,binary,...args]:script?[binary,...args]:args, {
    cwd: options.cwd,
    env:options.codexHome?{...env,CODEX_HOME:options.codexHome}:env,
    stdio:['pipe','pipe','pipe'], windowsHide:true, detached:process.platform!=='win32',
  });
}
export async function runCodex(args: string[], query: QueryOptions, config: CodexOptions): Promise<string> {
  if(query.signal?.aborted)throw new CoreError('CANCELLED','Cancelled');
  return new Promise((resolve,reject)=>{
    const child=spawnCodex(args,config);const diagnostics=new NativeDiagnostics();let output='',size=0,failure:Error|undefined,done=false;
    const fail=(error:Error)=>{if(!failure){failure=error;stopProcess(child);}};
    const abort=()=>fail(new CoreError('CANCELLED','Cancelled'));
    const stop=()=>{stopProcess(child);};
    const timer=setTimeout(()=>fail(new CoreError('CODEX_TIMEOUT','Codex request timed out')),config.codexTimeoutMs??20_000);
    query.signal?.addEventListener('abort',abort,{once:true});
    process.once('SIGINT',abort);process.once('SIGTERM',abort);process.once('exit',stop);
    const finish=(error?:Error)=>{if(done)return;done=true;clearTimeout(timer);query.signal?.removeEventListener('abort',abort);process.off('SIGINT',abort);process.off('SIGTERM',abort);process.off('exit',stop);error?reject(error):resolve(output);};
    child.stdout.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size>1024*1024)fail(new CoreError('OUTPUT_LIMIT','Codex response too large'));else output+=chunk.toString('utf8');});
    child.stderr.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size>1024*1024)fail(new CoreError('OUTPUT_LIMIT','Codex response too large'));else diagnostics.write(chunk);});
    child.on('error',error=>{diagnostics.observe(error);finish(diagnostics.error('CODEX_UNAVAILABLE','Codex unavailable'));});
    child.on('close',code=>finish(failure??(code===0?undefined:diagnostics.error('CODEX_UNAVAILABLE','Codex command failed'))));
    child.stdin.end();
    if(query.signal?.aborted)abort();
  });
}
export async function nativeVersion(query: QueryOptions, config: CodexOptions): Promise<string> {
  const text=(await runCodex(['--version'],query,config)).trim();
  // Preserve the complete agent identity; recognizing a version grants no capabilities.
  const version=text.length<=256?text.match(/^codex-cli (\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)$/)?.[1]:undefined;
  if(!version)throw new CoreError('NATIVE_PROTOCOL_ERROR','Unrecognized Codex version');
  return version;
}
