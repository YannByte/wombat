import {checkReference} from './finding.js';
import {resolve} from 'node:path';
import {workspaceCommand,type Command,type Result} from './composition/index.js';
import {t} from '@wombat/protocol/locale';
import {CoreError} from '@wombat/protocol';
import {agentErrorOutput} from './agent-cli.js';
import {OUTPUT_BYTES} from './agent-limits.js';
import {invalidInput,parseOptions,withCancellation} from './human-input.js';

const planning=['--case','--executor-agent','--executor-model','--sessions','--executor-effort','--reviewer-agent','--reviewer-model','--reviewer-effort','--reviewer-speed'];
const valued={
  agents:[],models:['--agent'],
  eval:[...planning,'--suite','--repetitions'],
  improve:[...planning,'--suite','--repetitions','--method','--from','--improver-agent','--improver-effort','--improver-model','--target','--steps','--strategy'],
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
  const fast=command==='improve'?['--executor-fast','--improver-fast']:command==='eval'?['--executor-fast']:[];
  const {get,positionals,json,help,flags,values}=parseOptions(args,
    command==='agents'||command==='models'?valued[command]:['--project',...valued[command]],fast);
  if (help) {
    const text=t('cli.task.help');
    process.stdout.write((json?JSON.stringify({outputVersion:1,command:'wombat '+command,commands:[],help:text,examples:[],next:[]}):text)+'\n');
    return 0;
  }
  if (positionals.length && (command==='agents'||command==='models') || positionals.length>1||command==='eval'&&positionals.length&&get('--case')) invalidInput(command);
  const from=get('--from');
  const ref=from?checkReference(from):undefined;
  if (ref && !ref.findingId) invalidInput('--from');
  const method=get('--method')??(ref && !positionals.length?'rules':'harness2');
  if (!['rules','harness2'].includes(method)) invalidInput('--method');
  if (method==='rules' && (!ref || positionals.length ||
      [...values.keys()].some(k=>!['--project','--method','--from'].includes(k)) ||
      fast.some(k=>flags.has(k)))) invalidInput('--method rules');
  const current=get('--improver-agent')==='current';
  if (current && (get('--improver-model') || get('--improver-effort') || flags.has('--improver-fast'))) invalidInput('--improver-agent current');
  const strategy=get('--strategy');
  if (strategy!==undefined && strategy!=='sequential' && strategy!=='parallel') invalidInput('--strategy');
  const number=(key:string)=>{
    const value=get(key);
    if (!value) return;
    if (!/^[1-9][0-9]*$/.test(value)||!Number.isSafeInteger(Number(value))) invalidInput(key);
    return Number(value);
  };
  return withCancellation(async signal=>{
    try {
      const options={project:resolve(get('--project')??process.cwd()),value:positionals[0],
        method,finding:ref?.findingId?{checkId:ref.checkId,findingId:ref.findingId}:undefined,
        agent:get(command==='models'?'--agent':'--executor-agent'),model:get('--executor-model'),suite:get('--suite'),caseId:get('--case'),target:get('--target'),
        repetitions:number('--repetitions'),steps:number('--steps'),strategy:strategy==='parallel'?'parallel' as const:strategy==='sequential'?'sequential' as const:undefined,sessions:number('--sessions'),
        improverAgent:current?undefined:get('--improver-agent'),improverSpeed:flags.has('--improver-fast')?'fast':undefined,
        reviewerAgent:get('--reviewer-agent'),reviewerSpeed:get('--reviewer-speed'),
        speed:flags.has('--executor-fast')?'fast':undefined,effort:get('--executor-effort'),reviewerEffort:get('--reviewer-effort'),improverEffort:get('--improver-effort'),
        reviewerModel:get('--reviewer-model'),improverSource:current?'current':undefined,improverModel:get('--improver-model'),runId:get('--run'),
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
