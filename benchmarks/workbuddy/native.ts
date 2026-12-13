import { spawn } from 'node:child_process';
import path from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { check, digest, home, type Environment, type Profile } from './plan.ts';
import { verify, type Adapter, type Request, type Response } from './docker.ts';

type Local = Extract<Environment,{local:true}>;
type Reply = Response & { environment?:Local };

async function invoke(input:Request, signal:AbortSignal, task?:string, suite?:string):Promise<Reply> {
  check(process.platform === 'darwin','Local development runs require macOS');
  const python = path.join(home,suite==='code'?'code-venv/bin/python':'office-venv/bin/python');
  const payload = input.action === 'execute' ? { ...input,archive:path.join(task!,'environment/workspace.tar.gz') } :
    input.action === 'judge' ? { ...input,task } : input;
  const env:NodeJS.ProcessEnv = {};
  for (const key of ['PATH','HOME','LANG','HTTPS_PROXY','HTTP_PROXY','NO_PROXY','CODEX_HOME']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  signal.throwIfAborted();
  const cwd = mkdtempSync('/private/tmp/wb-driver-');
  try {
    return await new Promise<Reply>((resolve,reject)=>{
      const proc = spawn(python,['-I','-B',path.join(import.meta.dirname,'local.py')],
        {env,cwd,detached:true,stdio:['pipe','pipe','pipe']});
      const stop = () => {
        if (proc.pid) try { process.kill(-proc.pid,'SIGKILL'); } catch { /* Already exited. */ }
      };
      signal.addEventListener('abort',stop,{once:true});
      const chunks:Buffer[] = [];
      let length = 0;
      proc.on('error',()=>reject(new Error('Local Office Python environment unavailable')));
      proc.stdin.on('error',stop);
      proc.stderr.resume();
      proc.stdout.on('data',(chunk:Buffer)=>{
        length += chunk.length;
        if (length > 96*1024*1024) stop();
        else chunks.push(chunk);
      });
      proc.on('close',code=>{
        signal.removeEventListener('abort',stop);
        if (length > 96*1024*1024) return reject(new Error('output limit'));
        if (signal.aborted || code !== 0) return reject(new Error(signal.aborted ? 'timeout' : 'Local Office driver failed'));
        try {
          const reply:Reply = JSON.parse(Buffer.concat(chunks).toString());
          check(!reply.error,reply.error ?? 'invalid');
          resolve(reply);
        } catch (error) { reject(error); }
      });
      proc.stdin.end(JSON.stringify(payload));
    });
  } finally { rmSync(cwd,{recursive:true,force:true}); }
}

export async function inspectLocal(profiles:Profile[],signal:AbortSignal,suite?:string) {
  let env:Local | undefined;
  for (const profile of profiles) {
    const reply = await invoke({action:'probe',profile},AbortSignal.any([signal,AbortSignal.timeout(30000)]),undefined,suite);
    verify(profile,reply);
    check(reply.environment && (!env || digest(env) === digest(reply.environment)),'Local runtime changed');
    env = reply.environment;
  }
  check(env,'No executor');
  return env;
}

export function localAdapter(env:Local, folder:string, id:string):Adapter {
  return async (request,signal)=>{
    const reply = await invoke(request,signal,path.join(folder,'tasks',id),path.basename(folder)==='wb-bench-code-v1.0'?'code':undefined);
    if (request.action !== 'judge') check(reply.version === env.codex,'agent drift');
    return reply;
  };
}
