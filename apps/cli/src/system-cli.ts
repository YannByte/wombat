import {writeHelp} from './help.js';
import {CoreError} from '@wombat/protocol';
import {t} from '@wombat/protocol/locale';
/** Local agent operations only; product queries use generated calls. */
export async function runSystemCli(argv:string[]):Promise<number>{
  if (argv[0]==='review') return (await import('./review-cli.js')).reviewCli(argv.slice(1));
  if (argv[0]==='approve') {
    if (argv.length!==2 || argv[1].startsWith('-') || !process.stdin.isTTY || !process.stdout.isTTY)
      throw new CoreError('INVALID_ARGUMENT',t('cli.approval.tty'));
    const {readApproval,decideApproval}=await import('./composition/index.js');
    const {id,scope,fingerprint}=readApproval(argv[1]);
    // Preserve field boundaries and visibly escape terminal controls and bidi overrides.
    const preview=JSON.stringify(scope,null,2).replace(/[\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g,
      c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
    process.stdout.write(preview+'\n');
    const {createInterface}=await import('node:readline/promises');
    const rl=createInterface({input:process.stdin,output:process.stdout});
    try {
      const approved=(await rl.question(t('cli.approval.ask')+' '))==='yes';
      decideApproval(id,fingerprint,approved);
      process.stdout.write(t(approved?'cli.approval.granted':'cli.approval.declined')+'\n');
      return approved?0:1;
    } finally {rl.close();}
  }
  argv=argv.filter(a=>a!=='--no-input');
  const [action,...args]=argv;
  if(!action||action==='--help'||action==='-h'){writeHelp('system',argv);return 0;}
  if(['doctor','update'].includes(action)&&(args.includes('--help')||args.includes('-h'))){writeHelp('system',argv);return 0;}
  if(action==='doctor')return (await import('./doctor-cli.js')).runDoctorCli(args);
  if(action==='update')return (await import('./update-cli.js')).runUpdateCli(args);
  if(action==='api'||action==='call')return (await import('./agent-cli.js')).runAgentCli(action,args);
  throw new CoreError('INVALID_ARGUMENT',t('cli.system.help'));
}
