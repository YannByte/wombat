import {writeHelp,systemHelp} from './help.js';
import {CoreError} from '@wombat/runtime/contracts';
export async function runSystemCli(argv:string[]):Promise<number>{
  if (argv[0]==='review'&&(argv.includes('--help')||argv.includes('-h'))){writeHelp('system',argv);return 0;}
  if (argv[0]==='review') return (await import('./review-cli.js')).reviewCli(argv.slice(1));
  argv=argv.filter(a=>a!=='--no-input');
  const [action,...args]=argv;
  if(!action||action==='--help'||action==='-h'||action==='--json'&&['--help','-h'].includes(args[0])){writeHelp('system',argv);return 0;}
  if(action==='doctor')return (await import('./doctor-cli.js')).runDoctorCli(args);
  if(action==='update')return (await import('./update-cli.js')).runUpdateCli(args);
  throw new CoreError('INVALID_ARGUMENT',systemHelp());
}
