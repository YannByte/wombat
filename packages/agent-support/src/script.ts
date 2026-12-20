import {spawnSync} from 'node:child_process';

// Parse UTF-8 source on stdin. Never execute a proposed script, import its modules or load site configuration.
export function pythonSyntax(text:string):boolean {
  const check=spawnSync('/usr/bin/python3',['-I','-B','-S','-c',
    "import sys; compile(sys.stdin.buffer.read().decode('utf8'), '<helper>', 'exec')"],{
    cwd:'/',env:{PATH:'/usr/bin:/bin'},timeout:2000,killSignal:'SIGKILL',input:text,maxBuffer:8192,windowsHide:true,
  });
  return !check.error && check.status===0;
}
