import {subcommands} from './routes.js';
import {CoreError} from '@wombat/protocol';
import {t} from '@wombat/protocol/locale';
import {catalog,summarize} from './composition/index.js';
import {parseOptions,invalidInput,withCancellation} from './human-input.js';
import {printResult} from './output.js';
import {cliErrorOutput} from './cli-error.js';

const task=['task','input','file'];
const criteria=[...task,'target','name','artifact','check','expect','preserve'];
const run=['executor-agent','executor-model','reviewer-model','sessions','change','revision','repetitions'];
const commands:Record<string,[number,string[],string[]?]>={
  'task list':[0,[]],'task import':[0,task],'task show':[1,[]],
  'case list':[0,['target']],'case show':[1,[]],'case save':[0,[...criteria,'from','from-task']],
  compare:[0,[...criteria,...run,'case','lesson','lesson-revision','task-key']],
  'suite create':[1,['cases']],'suite run':[1,run],'suite results':[1,[],['failed']],'suite diff':[2,[]],
  'lesson list':[0,[]],'lesson review':[1,['revision']],'lesson confirm':[1,['revision']],
  'lesson suggest':[0,['from','criterion','agent','source','task-key','topic','target','practice','invalid-when','counterexample']],
  'lesson test':[1,['revision','control','treatment']],
  report:[1,[],['usage','html','summary']],
};
const help={
  task:'wombat task import TASK.yaml | --task TEXT [--input FILE]\nwombat task list\nwombat task show ID',
  case:'wombat case save --from EVALUATION [--name NAME]\nwombat case save --file CASE.yaml | --task TEXT --target PATH --check COMMAND\nwombat case save --from-task ID --target PATH --expect TEXT [--artifact PATH]\nwombat case list\nwombat case show ID',
  compare:'wombat compare --task TEXT --input FILE --target AGENTS.md --change NEW.md --expect TEXT [--artifact report.txt] --executor-model MODEL [--sessions N] [--task-key KEY] [--lesson ID --lesson-revision HASH]\nwombat compare --file TASK.yaml --executor-model MODEL\nwombat compare --case ID --change ID [--revision HASH] --executor-model MODEL',
  suite:'wombat suite create NAME --cases ID,ID\nwombat suite run NAME --executor-model MODEL [--repetitions 1|3|5]\nwombat suite results ID [--failed]\nwombat suite diff ID ID',
  lesson:'wombat lesson suggest (--from EVALUATION [--criterion ID] | --source FILE --target PATH) --topic TEXT --practice TEXT --invalid-when TEXT --counterexample TEXT\nwombat lesson list\nwombat lesson review ID\nwombat lesson confirm ID --revision HASH\nwombat lesson test ID --revision HASH --control EVALUATION --treatment EVALUATION',
  report:'wombat report ID [--summary | --usage | --html]',
};
export async function nativeCli(argv:string[]) {
  const root=argv[0] as keyof typeof help;
  const group=root!=='compare'&&root!=='report';
  const command=group?root+' '+argv[1]:root;
  if (argv.includes('--help')||argv.includes('-h')||group&&!argv[1]) {
    const text=[help[root],...subcommands(root).map(k=>'wombat '+k+' --help')].join('\n')+'\n'+t('cli.native.help');
    process.stdout.write((argv.includes('--json')?JSON.stringify({outputVersion:1,command:'wombat '+root,help:text,
      commands:[...Object.keys(commands).filter(k=>k.startsWith(root+' ')),...subcommands(root)],examples:[],next:[]}):text)+'\n');
    return 0;
  }
  if (!Object.hasOwn(commands,command)) invalidInput(root);
  const [count,keys,flags=[]]=commands[command];
  const options=parseOptions(argv.slice(group?2:1),['project','fields',...keys].map(k=>'--'+k),
    ['--jsonl',...flags.map(k=>'--'+k)],['--input','--expect','--preserve','--check']);
  const jsonl=options.flags.has('--jsonl');
  if (jsonl&&(options.json||!['task list','case list','suite results','suite diff','lesson list'].includes(command))) invalidInput('--jsonl');
  if (options.positionals.length!==count&&!(command==='task import'&&options.positionals.length===1)) invalidInput(root);
  if (flags.filter(k=>options.flags.has('--'+k)).length>1) invalidInput(root);
  return withCancellation(async signal=>{
    try {
      const result=await catalog(command,options.positionals,options.values,options.flags,signal);
      printResult(summarize(result),options.json,options.get('--fields'),jsonl,!['compare','suite run'].includes(command));
      return result.status==='failed'?1:0;
    } catch (error) {
      const {error:failure}=cliErrorOutput(error,signal.aborted);
      printResult({status:'failed',summary:failure.message,data:failure},options.json||jsonl);
      return failure.code==='CANCELLED'?130:1;
    }
  });
}
