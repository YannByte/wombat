import {subcommands} from './routes.js';
import {checkReference} from './finding.js';
import {resolve} from 'node:path';
import {workspaceCommand,summarize,type Command} from './composition/index.js';
import {t} from '@wombat/protocol/locale';

import {cliErrorOutput} from './cli-error.js';
import {printResult} from './output.js';
import {invalidInput,parseOptions,withCancellation} from './human-input.js';

const planning=['--case','--executor-agent','--executor-model','--sessions','--executor-effort','--reviewer-agent','--reviewer-model','--reviewer-effort','--reviewer-speed'];
const valued={
  agents:[],models:['--agent'],
  eval:[...planning,'--suite','--repetitions'],
  improve:[...planning,'--method','--from','--improver-agent','--improver-effort','--improver-model','--target','--steps','--strategy'],
  status:['--run'],pause:['--run'],cancel:['--run'],stop:['--run'],resume:['--run','--step-budget-ms','--continue'],apply:['--revision','--activation-version','--evaluation','--run','--assessment'],undo:[],
};

export function isCommand(value:string):value is Command {return Object.hasOwn(valued,value);}

export async function taskCli(command:Command,args:string[]) {
  const fast=command==='improve'?['--executor-fast','--improver-fast']:command==='eval'?['--executor-fast']:[];
  const {get,positionals,json,help,flags,values}=parseOptions(args,
    command==='agents'||command==='models'?valued[command]:['--project','--fields',...valued[command]],[...fast,...command==='status'?['--brief']:[]]);
  if (help) {
    const text=[t('cli.task.help'),...subcommands(command).map(k=>'wombat '+k+' --help')].join('\n');
    process.stdout.write((json?JSON.stringify({outputVersion:1,command:'wombat '+command,commands:subcommands(command),help:text,examples:[],next:[]}):text)+'\n');
    return 0;
  }
  if (positionals.length && (command==='agents'||command==='models') || positionals.length>1||command==='eval'&&positionals.length&&get('--case')) invalidInput(command);
  const from=get('--from');
  const ref=from?checkReference(from):undefined;
  if (ref && !ref.findingId) invalidInput('--from');
  const method=get('--method')??(ref && !positionals.length?'rules':'harness2');
  if (!['rules','harness2'].includes(method)) invalidInput('--method');
  if (method==='rules' && (!ref || positionals.length ||
      [...values.keys()].some(k=>!['--project','--method','--from','--fields'].includes(k)) ||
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
        evaluationId:get('--evaluation'),assessmentId:get('--assessment'),revision:get('--revision'),activationVersion:number('--activation-version'),
        stepBudgetMs:number('--step-budget-ms'),continueToken:get('--continue')};
      let result=await workspaceCommand(command,options,{signal});
      while (!json && command==='resume' && !signal.aborted && result.status==='in_progress' &&
          result.next?.operation==='resume' && result.next.continueToken && result.next.continueToken!==options.continueToken) {
        options.continueToken=result.next.continueToken;
        result=await workspaceCommand(command,options,{signal});
      }
      printResult(summarize(result,flags.has('--brief')),json,get('--fields'),false,false);
      return result.status==='failed'?1:0;
    } catch(error) {
      const {error:failure}=cliErrorOutput(error,signal.aborted);
      printResult({status:'failed',summary:failure.message,data:failure},json);
      return failure.code==='CANCELLED'?130:1;
    }
  });
}
