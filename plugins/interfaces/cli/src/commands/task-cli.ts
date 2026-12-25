import {identify,lookup} from './references.js';
import {execute} from './execution.js';
import {moreCommands,usageLines} from './help.js';
import {terminal} from '../session.js';
import {readValue} from './detail-cli.js';
import {subcommands,taskRoute,taskValues} from './routes.js';
import {checkReference} from './finding.js';
import {resolve} from 'node:path';
import {workspaceCommand,summarize} from '../render/tasks.js';
import type {Command} from '../ports.js';
import {t} from '../copy/index.js';

import {outputFields} from './fields.js';
import {printFailure,executionExit,printResult} from '../render/output.js';
import {invalidInput,integer,parseOptions,withCancellation} from './human-input.js';

export function isCommand(value:string):value is Command {return Object.hasOwn(taskValues,value);}

export async function taskCli(command:Command,args:string[]) {
  const {planning,fast,valued,booleans,usage}=taskRoute(command);
  const {get,positionals,json,help,flags,values}=parseOptions(args,valued,booleans);
  if (help) {
    const text=[t(`cli.task.help.${command}`),...usage.map(usageLines),
      ...planning?[t('cli.runOptions')]:[],...command==='agents'||command==='models'?[]:[t('cli.catalog.help')],moreCommands(subcommands(command))].filter(Boolean).join('\n');
    terminal().stdout.write((json?JSON.stringify({outputVersion:1,command:'wombat '+command,commands:subcommands(command),help:text,examples:[],next:[]}):text)+'\n');
    return 0;
  }
  if (positionals.length && (command==='agents'||command==='models') || command!=='improve'&&positionals.length>1||command==='eval'&&positionals.length&&get('--case')) invalidInput(command);
  const project=resolve(get('--project')??process.cwd());
  const dryRun=flags.has('--dry-run'),save=flags.has('--save-plan');
  if(dryRun&&(save||get('--fields')))invalidInput('--dry-run');
  const from=get('--from');
  const saved=lookup(project,from,'D');
  const ref=saved?(saved.findingId?{checkId:saved.checkId,findingId:saved.findingId}:undefined):from?checkReference(from):undefined;
  if(saved&&!ref&&!saved.issueId)invalidInput('--from');
  if (ref && !ref.findingId) invalidInput('--from');
  const method=get('--method')??(ref && !positionals.length?'rules':'harness2');
  if (!['rules','harness2'].includes(method)) invalidInput('--method');
  if (method==='rules' && (!ref || positionals.length ||
      [...values.keys()].some(k=>!['--project','--method','--from','--fields'].includes(k)) ||
      fast.some(k=>flags.has(k)))) invalidInput('--method rules');
  if(method==='rules'&&save)invalidInput('--save-plan');
  const pin=command==='apply'?lookup(project,positionals[0],'C'):undefined;
  const receipt=command==='undo'?lookup(project,positionals[0],'U'):undefined;
  const run=['pause','cancel','stop','status','resume'].includes(command)?lookup(project,positionals[0],'R'):undefined;
  if(pin&&[...values.keys()].some(k=>!['--project','--fields'].includes(k))||run?.runId&&get('--run'))invalidInput(command);
  const current=get('--improver-agent')==='current';
  if (current && (get('--improver-model') || get('--improver-effort') || flags.has('--improver-fast'))) invalidInput('--improver-agent current');
  const direction=get('--direction'),mode=get('--mode')??(command==='improve'&&method!=='rules'?
    direction||['--case','--baseline-file','--reuse','--strategy','--steps'].some(k=>values.has(k))?'quick':'suggest':undefined);
  if(mode==='suggest'&&get('--model')&&(current||get('--improver-model')))invalidInput('--model');
  if((mode==='quick'||mode==='full')&&!get('--case')&&!get('--reuse')&&!get('--baseline-file'))invalidInput('--case');
  const paths=positionals.length>1?positionals.slice(1):undefined;
  if(saved&&get('--from-issue'))invalidInput('--from');
  const diagnosis=lookup(project,get('--from-issue'),'D')??(saved&&!ref?saved:undefined);
  const source=diagnosis?diagnosis.id+':'+diagnosis.issueId:get('--from-issue');
  const issue=source?checkReference(source):undefined;
  if(issue&&(!issue.findingId||ref||method==='rules'||!paths||!mode||!get('--agent')||
      mode!=='suggest'&&(!get('--case')||!get('--model'))))invalidInput('--from-issue');
  if (mode && !['suggest','quick','full'].includes(mode)) invalidInput('--mode');
  if (direction && (!['invariant','domain-specific'].includes(direction)||mode==='full')) invalidInput('--direction');
  if (mode==='suggest' && (['--case','--baseline-file','--executor-effort','--reuse','--steps','--strategy','--reviewer-agent','--reviewer-model','--reviewer-effort','--reviewer-speed'].some(k=>values.has(k))||flags.has('--executor-fast'))) invalidInput('--mode suggest');
  if (mode!=='suggest' && (get('--task')||get('--correction')||get('--preserve'))) invalidInput('--mode');
  const strategy=get('--strategy');
  if (strategy!==undefined && strategy!=='sequential' && strategy!=='parallel') invalidInput('--strategy');
  const number=(key:string)=>{
    const value=get(key);
    if (!value) return;
    return integer(value,key);
  };
  return withCancellation(async signal=>{
    try {
      const fields=outputFields(command,get('--fields'),flags.has('--brief'));
      const options={project,dryRun,value:pin?.id??receipt?.id??run?.id??positionals[0],
        issue:issue?.findingId?{diagnosisId:issue.checkId,issueId:issue.findingId}:undefined,mode,direction,reuseBaseline:get('--baseline-file')?readValue(get('--baseline-file')!,'--baseline-file',false):undefined,reuse:get('--reuse'),taskId:get('--task'),correction:get('--correction'),preserve:get('--preserve'),method,finding:ref?.findingId?{checkId:ref.checkId,findingId:ref.findingId}:undefined,
        agent:get('--agent'),model:mode==='suggest'?undefined:get('--model'),suite:get('--suite'),caseId:get('--case'),paths,
        trialTimeoutMs:number('--trial-timeout-ms'),timeoutMs:number('--timeout-ms'),repetitions:number('--repetitions'),steps:number('--steps'),domain:get('--domain'),category:get('--category'),
        strategy:strategy==='parallel'?'parallel' as const:strategy==='sequential'?'sequential' as const:undefined,sessions:number('--sessions'),
        improverAgent:current?undefined:get('--improver-agent'),improverSpeed:flags.has('--improver-fast')?'fast':undefined,
        reviewerAgent:get('--reviewer-agent'),reviewerSpeed:get('--reviewer-speed'),
        speed:flags.has('--executor-fast')?'fast':undefined,effort:get('--executor-effort'),reviewerEffort:get('--reviewer-effort'),improverEffort:get('--improver-effort'),
        reviewerModel:get('--reviewer-model'),improverSource:current?'current':undefined,improverModel:get('--improver-model')??(mode==='suggest'?get('--model'):undefined),
        runId:pin?.verification?.runId??run?.runId??get('--run'),reviewedTreeSha256:pin?.treeSha256,
        evaluationId:pin?.verification?.evaluationId??get('--evaluation'),assessmentId:pin?.verification?.assessmentId??get('--assessment'),
        revision:pin?.revision??get('--revision'),activationVersion:pin?.activationVersion??number('--activation-version'),
        stepBudgetMs:number('--step-budget-ms'),continueToken:get('--continue')};
      let result=await workspaceCommand(command,options,{signal},json);
      if(planning&&!save&&!dryRun||command==='resume'&&!json)
        result=await execute(result,options,signal,json,planning);
      if(!dryRun&&method!=='rules')result=identify(result,project,json);
      if(receipt&&!json&&!dryRun)result.summary=result.summary.replace(receipt.id,positionals[0]);
      printResult(summarize(result,flags.has('--brief')),json,fields,false,false,get('--project'));
      return command==='status'?0:executionExit(result.status);
    } catch(error) {
      return printFailure(error,signal,json,{project:get('--project')});
    }
  });
}
