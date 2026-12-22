import {start} from './composition/frontend.js';
import {cliPlugin} from '@wombat/interface-cli';

export async function run(args:string[]) {
  const controller=new AbortController();
  const stop=()=>controller.abort();
  process.once('SIGINT',stop);
  process.once('SIGTERM',stop);
  try {
    return await start(cliPlugin,args,{stdin:process.stdin,stdout:process.stdout,stderr:process.stderr,signal:controller.signal});
  } finally {
    process.off('SIGINT',stop);
    process.off('SIGTERM',stop);
  }
}
