import type {CatalogReply} from '../ports.js';
import {subcommands,nativeCommands as commands} from './routes.js';
import {CoreError} from '@wombat/protocol';
import {t} from '../copy/index.js';
import {action,summarize} from '../render/tasks.js';
import {terminal} from '../session.js';
import {parseOptions,invalidInput,withCancellation} from './human-input.js';
import {outputFields} from './fields.js';
import {executionExit,printResult} from '../render/output.js';
import {cliErrorOutput} from '../render/cli-error.js';

function summary(label:Extract<CatalogReply,{kind:'record'}>['label']){
  if(typeof label==='string')return label;
  if('state' in label)return label.state+' · '+label.count;
  if('left' in label)return label.left+' → '+label.right;
  return label.execution+' · '+(label.passRate===null?'N/A':Math.round(100*label.passRate)+'%');
}

const help={
  task:'wombat task import TASK.yaml | --task TEXT [--input FILE]\nwombat task list\nwombat task show ID',
  case:'wombat case save --from EVALUATION [--run RUN] [--name NAME]\nwombat case save --file CASE.yaml | --task TEXT --target PATH --check COMMAND [--requires TOOL] [--artifact FILE --artifact-sha256 HASH]\nwombat case save --from-task ID --target PATH --expect TEXT [--artifact PATH]\nwombat case list\nwombat case show ID',
  compare:'wombat compare --task TEXT --input FILE --change ID|NEW.md --expect TEXT [--artifact report.txt] [--artifact-sha256 HASH] --executor-model MODEL [--requires TOOL] [--sessions N] [--trial-timeout-ms MS] [--task-key KEY] [--lesson ID --lesson-revision HASH [--apply-lesson]]\nwombat compare --file TASK.yaml --executor-model MODEL\nwombat compare --case ID --change ID [--revision HASH] --executor-model MODEL',
  suite:'wombat suite create NAME --cases ID,ID\nwombat suite run NAME --executor-model MODEL [--repetitions 1|3|5] [--trial-timeout-ms MS] [--timeout-ms MS]\nwombat suite results ID [--failed]\nwombat suite diff ID ID',
  lesson:'wombat lesson suggest (--from EVALUATION [--run RUN] [--criterion ID] | --source FILE --target PATH) --topic TEXT --practice TEXT --invalid-when TEXT --counterexample TEXT\nwombat lesson list\nwombat lesson review ID\nwombat lesson confirm ID --revision HASH\nwombat lesson test ID --revision HASH --control EVALUATION[:RUN] --treatment EVALUATION[:RUN]',
  report:'wombat report ID [--run RUN] [--summary | --usage]',
};
export async function nativeCli(argv:string[]) {
  const root=argv[0] as keyof typeof help;
  const group=root!=='compare'&&root!=='report';
  const command=group?root+' '+argv[1]:root;
  if (argv.includes('--help')||argv.includes('-h')||group&&!argv[1]) {
    const text=[help[root],...subcommands(root).map(k=>'wombat '+k+' --help')].join('\n')+'\n'+t('cli.native.help');
    terminal().stdout.write((argv.includes('--json')?JSON.stringify({outputVersion:1,command:'wombat '+root,help:text,
      commands:[...Object.keys(commands).filter(k=>k.startsWith(root+' ')),...subcommands(root)],examples:[],next:[]}):text)+'\n');
    return 0;
  }
  if (!Object.hasOwn(commands,command)) invalidInput(root);
  const [count,keys,flags=[]]=commands[command];
  const options=parseOptions(argv.slice(group?2:1),['project','fields',...keys].map(k=>'--'+k),
    ['--jsonl',...flags.map(k=>'--'+k)],['--requires','--input','--expect','--preserve','--check']);
  const jsonl=options.flags.has('--jsonl');
  if (jsonl&&(options.json||!['task list','case list','suite results','suite diff','lesson list'].includes(command))) invalidInput('--jsonl');
  if (options.positionals.length!==count&&!(command==='task import'&&options.positionals.length===1)) invalidInput(root);
  if (flags.filter(k=>options.flags.has('--'+k)).length>1) invalidInput(root);
  return withCancellation(async signal=>{
    try {
      const fields=outputFields(command==='compare'&&options.get('--case')?'suite run':command,options.get('--fields'));
      const reply=await terminal().operations.catalog(command,options.positionals,
        new Map([...options.values].filter(([key])=>key!=='--fields').map(([key,values])=>[key.slice(2),values])),
        new Set(flags.filter(key=>options.flags.has('--'+key))),signal);
      const result=reply.kind==='result'?action(reply.value):{status:reply.waiting?'waiting' as const:'completed' as const,summary:summary(reply.label),data:reply.data};
      printResult(summarize(result),options.json,fields,jsonl,!['compare','suite run'].includes(command),options.get('--project'));
      return executionExit(result.status);
    } catch (error) {
      const {error:failure}=cliErrorOutput(error,signal.aborted);
      printResult({status:'failed',summary:failure.message,data:failure},options.json||jsonl,undefined,false,false,options.get('--project'));
      return failure.code==='CANCELLED'?130:1;
    }
  });
}
