import childProcess from 'node:child_process';
import {CoreError} from '@wombat/protocol/contracts';

const parser = `import sys
try:
    compile(sys.stdin.buffer.read().decode('utf8'), '<helper>', 'exec')
except (SyntaxError, ValueError):
    print('invalid')
else:
    print('valid')
`;

// Parse UTF-8 source on stdin. Never execute a proposed script, import its modules or load site configuration.
export function pythonSyntax(text:string):boolean {
  // Allow for a cold macOS developer-tool launch. Only a parser verdict can request a draft repair.
  const check=childProcess.spawnSync('/usr/bin/python3',['-I','-B','-S','-c',parser],{
    cwd:'/',env:{PATH:'/usr/bin:/bin'},timeout:10000,killSignal:'SIGKILL',input:text,encoding:'utf8',maxBuffer:8192,windowsHide:true,
  });
  if (!check.error && check.status===0) {
    if (check.stdout==='valid\n') return true;
    if (check.stdout==='invalid\n') return false;
  }
  throw new CoreError('CAPABILITY_UNAVAILABLE',check.error && 'code' in check.error && check.error.code==='ETIMEDOUT'
    ? 'Python syntax validation timed out.' : 'Python syntax validation is unavailable.');
}
