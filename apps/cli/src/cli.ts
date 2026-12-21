import {routeName,subcommands} from './routes.js';
import {cliErrorOutput} from './cli-error.js';
import { CoreError } from '@wombat/protocol';
import { t } from '@wombat/protocol/locale';
import metadata from '../package.json' with { type: 'json' };
import { configureLanguage } from './locale.js';
import { parseOptions } from './human-input.js';
import { writeHelp } from './help.js';

export async function runCli(args: string[]): Promise<number> {
  try {
    const argv = configureLanguage(args);
    const name=argv.slice(0,2).join(' ');
    if (argv.length>=2 && routeName(name)) return await (await import('./detail-cli.js')).detailCli(name,argv.slice(2));
    if(argv[0]==='diagnose')return await (await import('./diagnose-cli.js')).diagnoseCli(argv.slice(1));
    if (['change','explore','reflection','skill'].includes(argv[0]) && (!argv[1]||argv.includes('--help')||argv.includes('-h'))) {
      const commands=subcommands(argv[0]),help=commands.map(k=>'wombat '+k+' --help').join('\n');
      process.stdout.write((argv.includes('--json')?JSON.stringify({outputVersion:1,command:'wombat '+argv[0],commands,help,examples:[],next:[]}):help)+'\n');
      return 0;
    }
    if (['task','case','suite','lesson','compare','report'].includes(argv[0])) return await (await import('./native-cli.js')).nativeCli(argv);
    if (argv[0]==='view') return await (await import('./workspace-cli.js')).workspaceCli(argv[0],argv.slice(1));
    if (argv[0] === 'system') return await (await import('./system-cli.js')).runSystemCli(argv.slice(1));
    if (argv[0]&&!argv[0].startsWith('-')) {
      const {isCommand,taskCli}=await import('./task-cli.js');
      if (isCommand(argv[0])) return await taskCli(argv[0],argv.slice(1));
    }
    const parsed = parseOptions(argv, [], ['--version']);
    if (parsed.positionals.length)
      throw new CoreError('INVALID_ARGUMENT', t('cli.invalidArgument', { value: parsed.positionals[0] }));
    if (parsed.flags.has('--version') && !parsed.help) {
      process.stdout.write((parsed.json
        ? JSON.stringify({ outputVersion: 5, name: 'Wombat', version: metadata.version })
        : 'Wombat ' + metadata.version) + '\n');
    } else writeHelp('root', argv);
    return 0;
  } catch (error) {
    const failure=cliErrorOutput(error);
    const {code}=failure.error;
    const message=error instanceof CoreError && code==='INVALID_ARGUMENT'?error.message.replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,'').slice(0,512):failure.summary;
    if (args.includes('--json')||args.includes('--jsonl')) {
      failure.summary=message;
      failure.error.message=message;
      process.stdout.write(JSON.stringify(failure)+'\n');
    }
    else process.stderr.write(message + '\n');
    return code === 'CANCELLED' ? 130 : 1;
  }
}
