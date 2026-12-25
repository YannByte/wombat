import {terminal} from './session.js';
import {routeName,subcommands} from './commands/routes.js';
import {cliErrorOutput} from './render/cli-error.js';
import { CoreError } from '@wombat/runtime/contracts';
import { t } from './copy/index.js';
import metadata from '../package.json' with { type: 'json' };
import {inLanguage} from './copy/index.js';
import { parseLanguageArgs } from './locale.js';
import { parseOptions } from './commands/human-input.js';
import { moreCommands,writeHelp } from './commands/help.js';

export async function runCli(args: string[]): Promise<number> {
  try {
    const {argv,locale}=parseLanguageArgs(args);
    return await inLanguage(locale,async()=>{
      try{
        const io=terminal();
        if(!argv.length&&io.stdin.isTTY&&io.stdout.isTTY&&
          !io.operations.currentAgent()&&io.operations.home)
          return await (await import('./tui/main.js')).interactive(io,locale);
        return await dispatch(argv);
      }catch(error){return failureExit(args,error);}
    });
  } catch(error){return failureExit(args,error);}
}

async function dispatch(argv:string[]){
    const name=argv.slice(0,2).join(' ');
    if(argv[0]==='trial'||name==='diagnose review'||name==='eval review')
      return (await import('./commands/verification.js')).verificationCli(argv);
    if (argv.length>=2 && routeName(name)) return await (await import('./commands/detail-cli.js')).detailCli(name,argv.slice(2));
    if(argv[0]==='diagnose')return await (await import('./commands/diagnose-cli.js')).diagnoseCli(argv.slice(1));
    if (['change','explore','reflection','skill'].includes(argv[0]) && (!argv[1]||argv.includes('--help')||argv.includes('-h'))) {
      const commands=subcommands(argv[0]);
      const topic=argv[0] as 'change'|'explore'|'reflection'|'skill';
      const help=[t(`cli.help.${topic}`),moreCommands(commands)].join('\n');
      terminal().stdout.write((argv.includes('--json')?JSON.stringify({outputVersion:1,command:'wombat '+argv[0],commands,help,examples:[],next:[]}):help)+'\n');
      return 0;
    }
    if (['task','case','suite','lesson','compare','report'].includes(argv[0])) return await (await import('./commands/catalog-cli.js')).catalogCli(argv);
    if (argv[0]==='view') return await (await import('./commands/workspace-cli.js')).workspaceCli(argv[0],argv.slice(1));
    if (argv[0] === 'system') return await (await import('./commands/system-cli.js')).runSystemCli(argv.slice(1));
    if (argv[0]&&!argv[0].startsWith('-')) {
      const {isCommand,taskCli}=await import('./commands/task-cli.js');
      if (isCommand(argv[0])) return await taskCli(argv[0],argv.slice(1));
    }
    const parsed = parseOptions(argv, [], ['--version']);
    if (parsed.positionals.length)
      throw new CoreError('INVALID_ARGUMENT', t('cli.invalidArgument', { value: parsed.positionals[0] }));
    if (parsed.flags.has('--version') && !parsed.help) {
      terminal().stdout.write((parsed.json
        ? JSON.stringify({ outputVersion: 5, name: 'Wombat', version: metadata.version })
        : 'Wombat ' + metadata.version) + '\n');
    } else writeHelp('root', argv);
    return 0;
}

function failureExit(args:string[],error:unknown){
    const failure=cliErrorOutput(error,terminal().signal.aborted);
    const {code}=failure.error;
    const message=error instanceof CoreError && code==='INVALID_ARGUMENT'?error.message.replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,'').slice(0,512):failure.summary;
    if (args.includes('--json')||args.includes('--jsonl')) {
      failure.summary=message;
      failure.error.message=message;
      terminal().stdout.write(JSON.stringify(failure)+'\n');
    }
    else terminal().stderr.write(message + '\n');
    return code === 'CANCELLED' ? 130 : 1;
}
