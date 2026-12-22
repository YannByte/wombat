import {terminal} from '../session.js';
import {readValue} from './detail-cli.js';
import {subcommands,taskValues as valued} from './routes.js';
import {checkReference} from './finding.js';
import {resolve} from 'node:path';
import {workspaceCommand,summarize} from '../render/tasks.js';
import type {Command} from '../ports.js';
import {t} from '../copy/index.js';

import {cliErrorOutput} from '../render/cli-error.js';
import {outputFields} from './fields.js';
import {executionExit,printResult} from '../render/output.js';
import {invalidInput,parseOptions,withCancellation} from './human-input.js';

export function isCommand(value:string):value is Command {return Object.hasOwn(valued,value);}

const taskUsage=[
  "wombat improve GOAL PATH --from-issue DIAGNOSIS_ID:ISSUE_ID --mode suggest --executor-agent codex",
  "wombat agents",
  "wombat models --agent AGENT",
  "wombat eval CASE [--sessions N] [--trial-timeout-ms MS] [--timeout-ms MS] --executor-agent AGENT --executor-model MODEL [--executor-effort LEVEL] [--reviewer-agent AGENT] [--reviewer-model MODEL] [--reviewer-speed fast] [--reviewer-effort LEVEL] [--executor-fast] [--repetitions 1|3|5]",
  "wombat eval --suite SUITE_ID [--sessions N] [--trial-timeout-ms MS] [--timeout-ms MS] --executor-agent AGENT --executor-model MODEL [--executor-effort LEVEL] [--reviewer-agent AGENT] [--reviewer-model MODEL] [--reviewer-speed fast] [--reviewer-effort LEVEL] [--executor-fast]",
  "wombat improve --from CHECK_ID:FINDING_ID [--method rules]",
  "wombat improve GOAL [PATH …] --mode suggest [--preserve TEXT] [--correction FILE] [--task ID] [--improver-agent current|AGENT] [--improver-model MODEL]",
  "wombat improve [--method harness2] [--mode quick|full] [--direction invariant|domain-specific] [--reuse EXPLORATION_ID] [--from CHECK_ID:FINDING_ID] \"GOAL\" [PATH …] --case CASE_ID --executor-agent AGENT --executor-model MODEL [--executor-effort LEVEL] [--improver-agent AGENT|current] [--improver-model MODEL] [--improver-effort LEVEL] [--improver-fast] [--reviewer-agent AGENT] [--reviewer-model MODEL] [--reviewer-speed fast] [--reviewer-effort LEVEL] [--executor-fast] [--domain general|code|web|office] [--category CATEGORY] [--strategy sequential|parallel] [--steps K] [--sessions N]",
  "wombat status ID [--run RUN_ID] [--brief]",
  "wombat pause ID [--run RUN_ID]",
  "wombat cancel ID [--run RUN_ID]",
  "wombat stop ID [--run RUN_ID]",
  "wombat resume ID [--run RUN_ID] [--step-budget-ms MS] [--continue TOKEN]",
  "wombat apply CHANGE_ID --revision REVISION --activation-version VERSION [--evaluation ID --run RUN_ID --assessment ID]",
  "wombat undo RECEIPT_ID",
].join('\n');

export async function taskCli(command:Command,args:string[]) {
  const fast=command==='improve'?['--executor-fast','--improver-fast']:command==='eval'?['--executor-fast']:[];
  const {get,positionals,json,help,flags,values}=parseOptions(args,
    command==='agents'||command==='models'?valued[command]:['--project','--fields',...valued[command]],[...fast,...command==='status'?['--brief']:[]]);
  if (help) {
    const text=[taskUsage,t('cli.native.help'),...subcommands(command).map(k=>'wombat '+k+' --help')].join('\n');
    terminal().stdout.write((json?JSON.stringify({outputVersion:1,command:'wombat '+command,commands:subcommands(command),help:text,examples:[],next:[]}):text)+'\n');
    return 0;
  }
  if (positionals.length && (command==='agents'||command==='models') || command!=='improve'&&positionals.length>1||command==='eval'&&positionals.length&&get('--case')) invalidInput(command);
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
  const direction=get('--direction'),mode=get('--mode')??(direction?'quick':undefined);
  const paths=positionals.length>1?positionals.slice(1):undefined;
  const source=get('--from-issue');
  const issue=source?checkReference(source):undefined;
  if(issue&&(!issue.findingId||ref||method==='rules'||!paths||!mode||!get('--executor-agent')||
      mode!=='suggest'&&(!get('--case')||!get('--executor-model'))))invalidInput('--from-issue');
  if (mode && !['suggest','quick','full'].includes(mode)) invalidInput('--mode');
  if (direction && (!['invariant','domain-specific'].includes(direction)||mode==='full')) invalidInput('--direction');
  if (mode==='suggest' && (['--case','--baseline-file','--executor-model','--executor-effort','--reuse','--steps','--strategy','--reviewer-agent','--reviewer-model','--reviewer-effort','--reviewer-speed'].some(k=>values.has(k))||flags.has('--executor-fast'))) invalidInput('--mode suggest');
  if (mode!=='suggest' && (get('--task')||get('--correction')||get('--preserve'))) invalidInput('--mode');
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
      const fields=outputFields(command,get('--fields'),flags.has('--brief'));
      const options={project:resolve(get('--project')??process.cwd()),value:positionals[0],
        issue:issue?.findingId?{diagnosisId:issue.checkId,issueId:issue.findingId}:undefined,mode,direction,reuseBaseline:get('--baseline-file')?readValue(get('--baseline-file')!,'--baseline-file',false):undefined,reuse:get('--reuse'),taskId:get('--task'),correction:get('--correction'),preserve:get('--preserve'),method,finding:ref?.findingId?{checkId:ref.checkId,findingId:ref.findingId}:undefined,
        agent:get(command==='models'?'--agent':'--executor-agent'),model:get('--executor-model'),suite:get('--suite'),caseId:get('--case'),paths,
        trialTimeoutMs:number('--trial-timeout-ms'),timeoutMs:number('--timeout-ms'),repetitions:number('--repetitions'),steps:number('--steps'),domain:get('--domain'),category:get('--category'),
        strategy:strategy==='parallel'?'parallel' as const:strategy==='sequential'?'sequential' as const:undefined,sessions:number('--sessions'),
        improverAgent:current?undefined:get('--improver-agent'),improverSpeed:flags.has('--improver-fast')?'fast':undefined,
        reviewerAgent:get('--reviewer-agent'),reviewerSpeed:get('--reviewer-speed'),
        speed:flags.has('--executor-fast')?'fast':undefined,effort:get('--executor-effort'),reviewerEffort:get('--reviewer-effort'),improverEffort:get('--improver-effort'),
        reviewerModel:get('--reviewer-model'),improverSource:current?'current':undefined,improverModel:get('--improver-model'),runId:get('--run'),
        evaluationId:get('--evaluation'),assessmentId:get('--assessment'),revision:get('--revision'),activationVersion:number('--activation-version'),
        stepBudgetMs:number('--step-budget-ms'),continueToken:get('--continue')};
      let result=await workspaceCommand(command,options,{signal});
      while (!json && command==='resume' && !signal.aborted && result.status==='in_progress' &&
          result.next?.operation==='resume' && result.next.continueToken && result.next.continueToken!==options.continueToken) {
        options.value=result.next.id??options.value;
        options.runId=result.next.runId;
        options.continueToken=result.next.continueToken;
        result=await workspaceCommand(command,options,{signal});
      }
      printResult(summarize(result,flags.has('--brief')),json,fields,false,false,get('--project'));
      return command==='status'?0:executionExit(result.status);
    } catch(error) {
      const {error:failure}=cliErrorOutput(error,signal.aborted);
      printResult({status:'failed',summary:failure.message,data:failure},json,undefined,false,false,get('--project'));
      return failure.code==='CANCELLED'?130:1;
    }
  });
}
