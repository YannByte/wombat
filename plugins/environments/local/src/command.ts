import {spawn} from 'node:child_process';
import {realpathSync} from 'node:fs';
import path from 'node:path';
import {CoreError} from '@wombat/protocol/shared';
import {within,type CommandExecution} from '@wombat/runtime';
import {launcherDigest,stopProcess} from '@wombat/agent-support';
import {checks,invalid,type Tool} from './tools.js';

const unavailable=()=>new CoreError('ISOLATION_UNCONFIRMED','Cannot verify the local command sandbox.');
const bash = '/bin/bash';

type Sandbox = {root: string; profile: string; env: NodeJS.ProcessEnv};

function execute(box: Sandbox, cwd: string, command: string, signal: AbortSignal,
    output: (channel: 'stdout'|'stderr', bytes: Buffer) => void, stdin?:Uint8Array) {
  return new Promise<number>((resolve,reject) => {
    signal.throwIfAborted();
    const child = spawn('/usr/bin/sandbox-exec', ['-p',box.profile,bash,'--noprofile','--norc','-c',command],
      {cwd, env:box.env, detached:true, stdio:'pipe'});
    const stop = () => stopProcess(child);
    signal.addEventListener('abort',stop,{once:true});
    // A command may deliberately finish without consuming its input.
    child.stdin.on('error',()=>{});
    child.stdin.end(stdin);
    let remaining = 8 * 1024 * 1024;
    for (const channel of ['stdout','stderr'] as const) {
      child[channel].on('data',(chunk:Buffer) => {
        remaining -= chunk.length;
        if (remaining < 0) stop();
        else output(channel,chunk);
      });
    }
    child.once('error',stop);
    child.once('exit',stop);
    child.once('close',code => {
      signal.removeEventListener('abort',stop);
      if (code === null || signal.aborted || remaining < 0) reject(unavailable());
      else resolve(code);
    });
  });
}

export async function sandbox(root:string,tmp:string,mounted:{dir:string;read:string[]}|undefined,
    tools:Tool[],signal:AbortSignal) {
  if (process.platform!=='darwin') {
    if (tools.length) throw unavailable();
    return {isolation:'native',exec:undefined};
  }
  const dir = mounted && realpathSync(mounted.dir);
  if (dir?.includes(path.delimiter)) throw unavailable();
  const paths = dir && mounted ? [dir,...mounted.read] : [];
  const profile = [
    '(version 1)', '(deny default)', '(import "system.sb")', '(deny network*)',
    '(allow process* sysctl-read file-read-metadata)', '(allow signal (target self))',
    '(allow file-read* file-map-executable (subpath "/bin") (subpath "/usr/bin") (subpath "/usr/sbin"))',
    '(allow file-read* (subpath "/dev") (literal "/private/etc/localtime"))',
    '(allow file-write* (literal "/dev/null"))',
    ...paths.map(p => '(allow file-read* file-map-executable (subpath '+JSON.stringify(p)+'))'),
    ...[root,tmp].map(p => '(allow file-read* file-write* (subpath '+JSON.stringify(p)+'))'),
  ].join('\n');
  const box = {root,profile,env:{HOME:tmp,TMPDIR:tmp,LANG:'en_US.UTF-8',PYTHONNOUSERSITE:'1',
    PYTHONDONTWRITEBYTECODE:'1',PATH:[dir,'/usr/bin','/bin','/usr/sbin','/sbin'].filter(Boolean).join(':')}};
  const deadline=AbortSignal.any([signal,AbortSignal.timeout(10000)]);
  if (await execute(box,tmp,'test -n "$BASH_VERSION"',deadline,()=>{})) throw unavailable();
  for (const tool of tools) {
    let version='';
    try {
      const code=await execute(box,tmp,checks[tool.name],deadline,(_,chunk)=>{
        if (version.length<512) version+=chunk.toString('utf8',0,512);
      });
      if (code) throw invalid(tool.name);
      tool.version=version.match(/\b\d+\.\d+(?:\.\d+)?\b/)?.[0]??'unknown';
    } catch {
      signal.throwIfAborted();
      throw invalid(tool.name);
    }
  }
  const exec:CommandExecution=(cwd,command,cancel,output,stdin)=>{
    const directory=realpathSync(cwd);
    if (!path.isAbsolute(cwd) || !within(root,directory) || command.includes('\0') ||
        Buffer.byteLength(command)>256*1024) throw unavailable();
    return execute(box,directory,command,AbortSignal.any([signal,cancel]),output,stdin);
  };
  // Native command callbacks receive stdin from the Agent. Only fixed arguments and
  // shell-quoted literals reach the launcher. Parse the command inside Seatbelt.
  const quote=(arg:string)=>"'"+arg.replaceAll("'","'\\''")+"'";
  const isolateCommand=(command:string)=>{
    if (command.includes('\0') || Buffer.byteLength(command)>32768) throw unavailable();
    return ['/usr/bin/env','-i',...Object.entries(box.env).map(([key,value])=>key+'='+value),
      '/usr/bin/sandbox-exec','-p',profile,bash,'--noprofile','--norc','-c',command].map(quote).join(' ');
  };
  return {exec,isolateCommand,isolation:'macos-seatbelt:'+await launcherDigest(bash,signal)};
}
