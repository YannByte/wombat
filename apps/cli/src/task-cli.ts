import {resolve} from 'node:path';
import {workspaceCommand,type Command,type Result} from './composition/index.js';
import {t} from '@wombat/protocol/locale';
import {CoreError} from '@wombat/protocol';
import {agentErrorOutput} from './agent-cli.js';
import {OUTPUT_BYTES} from './agent-limits.js';
import {invalidInput,parseOptions,withCancellation} from './human-input.js';

const planning=['--case','--agent','--model','--sessions','--effort','--speed','--reviewer-agent','--reviewer-model','--reviewer-effort','--reviewer-speed'];
const valued={
  agents:[],models:['--agent'],
  eval:[...planning,'--suite','--repetitions'],
  improve:[...planning,'--suite','--repetitions','--improver','--improver-agent','--improver-speed','--improver-effort','--improver-model','--target','--rounds'],
  status:['--run'],pause:['--run'],cancel:['--run'],stop:['--run'],resume:['--run','--step-budget-ms','--continue'],apply:['--revision','--evaluation','--run','--assessment'],undo:[],
};

export function isCommand(value:string):value is Command {return Object.hasOwn(valued,value);}

function show(result:Result<unknown>,json:boolean) {
  const choices=Array.isArray(result.data)?result.data.map(item=>item.caseId+'  '+item.title):[];
  const more=result.next?.operation==='resume'?[t('cli.task.resume',{id:result.next.id??''})]:[];
  const encoded=(json?JSON.stringify(result):[result.summary,...choices,...more].join('\n')
    .replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,''))+'\n';
  if (Buffer.byteLength(encoded)>OUTPUT_BYTES) throw new CoreError('OUTPUT_LIMIT','OUTPUT_LIMIT');
  process.stdout.write(encoded);
}

export async function taskCli(command:Command,args:string[]) {
  const {get,positionals,json,help}=parseOptions(args,command==='agents'||command==='models'?valued[command]:['--project',...valued[command]]);
  if (help) {
    const text=t('cli.task.help');
    process.stdout.write((json?JSON.stringify({outputVersion:1,command:'wombat '+command,commands:[],help:text,examples:[],next:[]}):text)+'\n');
    return 0;
  }
  if (positionals.length && (command==='agents'||command==='models') || positionals.length>1||command==='eval'&&positionals.length&&get('--case')) invalidInput(command);
  const number=(key:string)=>{
    const value=get(key);
    if (!value) return;
    if (!/^[1-9][0-9]*$/.test(value)||!Number.isSafeInteger(Number(value))) invalidInput(key);
    return Number(value);
  };
  return withCancellation(async signal=>{
    try {
      const options={project:resolve(get('--project')??process.cwd()),value:positionals[0],
        agent:get('--agent'),model:get('--model'),suite:get('--suite'),caseId:get('--case'),target:get('--target'),
        repetitions:number('--repetitions'),rounds:number('--rounds'),sessions:number('--sessions'),
        improverAgent:get('--improver-agent'),improverSpeed:get('--improver-speed'),
        reviewerAgent:get('--reviewer-agent'),reviewerSpeed:get('--reviewer-speed'),
        speed:get('--speed'),effort:get('--effort'),reviewerEffort:get('--reviewer-effort'),improverEffort:get('--improver-effort'),
        reviewerModel:get('--reviewer-model'),improverSource:get('--improver'),improverModel:get('--improver-model'),runId:get('--run'),
        evaluationId:get('--evaluation'),assessmentId:get('--assessment'),revision:get('--revision'),
        stepBudgetMs:number('--step-budget-ms'),continueToken:get('--continue')};
      let result=await workspaceCommand(command,options,{signal});
      while (!json && command==='resume' && !signal.aborted && result.status==='in_progress' &&
          result.next?.operation==='resume' && result.next.continueToken && result.next.continueToken!==options.continueToken) {
        options.continueToken=result.next.continueToken;
        result=await workspaceCommand(command,options,{signal});
      }
      show(result,json);
      return 0;
    } catch(error) {
      const {error:failure}=agentErrorOutput(error,signal.aborted);
      show({status:'failed',summary:failure.message,data:failure},json);
      return failure.code==='CANCELLED'?130:1;
    }
  });
}
