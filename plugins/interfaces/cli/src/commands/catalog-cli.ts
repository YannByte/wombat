import {offlineReport,reviewLines} from '../render/report.js';
import {projectCommand} from './command.js';
import {catalog} from './catalog.js';
import type {Result} from '../ports.js';
import {resolve} from 'node:path';
import {identify,lookup} from './references.js';
import {execute} from './execution.js';
import {moreCommands,usageLines} from './help.js';
import type {CatalogReply} from '../ports.js';
import {subcommands,catalogCommands as commands} from './routes.js';
import {CoreError} from '@wombat/runtime/contracts';
import {label as display,t} from '../copy/index.js';
import {action,previewResult,summarize} from '../render/tasks.js';
import {terminal} from '../session.js';
import {parseOptions,invalidInput,withCancellation} from './human-input.js';
import {outputFields} from './fields.js';
import {executionExit,printResult} from '../render/output.js';
import {cliErrorOutput} from '../render/cli-error.js';

function summary(command:string,label:Extract<CatalogReply,{kind:'record'}>['label']){
  if(typeof label==='string'){
    if(command==='task list')return t('cli.catalog.tasks',{count:label});
    if(command==='case list')return t('cli.catalog.casesCount',{count:label});
    if(command==='lesson list')return t('cli.catalog.lessons',{count:label});
    return command==='report'?display(label):label;
  }
  if('state' in label)return t('cli.catalog.results',{state:display(label.state),count:label.count});
  if('left' in label)return t('cli.catalog.compare',label);
  return t('cli.catalog.report',{execution:display(label.execution),
    rate:label.passRate===null?t('cli.catalog.rateUnknown'):Math.round(100*label.passRate)+'%'});
}

const help={
  task:'wombat task import TASK.yaml | --task TEXT [--input FILE]\nwombat task list\nwombat task show ID',
  case:'wombat case save --from EVALUATION [--run RUN] [--name NAME]\nwombat case save --file CASE.yaml | --task TEXT --target PATH --check COMMAND [--requires TOOL] [--artifact FILE --artifact-sha256 HASH]\nwombat case save --from-task ID --target PATH --expect TEXT [--artifact PATH]\nwombat case list\nwombat case show ID',
  compare:'wombat compare --task TEXT --input FILE --change ID|NEW.md --expect TEXT [--artifact report.txt] [--artifact-sha256 HASH] --agent AGENT --model MODEL [--requires TOOL] [--sessions N] [--trial-timeout-ms MS] [--task-key KEY] [--lesson ID --lesson-revision HASH [--apply-lesson]]\nwombat compare --file TASK.yaml --agent AGENT --model MODEL\nwombat compare (--case ID | --suite NAME) --change ID [--revision HASH] --agent AGENT --model MODEL [--repetitions 1|3|5]',
  suite:'wombat suite create NAME --cases ID,ID\nwombat suite run NAME --agent AGENT --model MODEL [--repetitions 1|3|5] [--trial-timeout-ms MS] [--timeout-ms MS]\nwombat suite results ID [--failed]\nwombat suite diff ID ID',
  lesson:'wombat lesson suggest (--from EVALUATION [--run RUN] [--criterion ID] | --source FILE --target PATH) --topic TEXT --practice TEXT --invalid-when TEXT --counterexample TEXT\nwombat lesson list\nwombat lesson review ID\nwombat lesson confirm ID --revision HASH\nwombat lesson test ID --revision HASH --control EVALUATION[:RUN] --treatment EVALUATION[:RUN]',
  report:'wombat report ID [--run RUN] [--summary | --tasks | --diff | --evidence | --usage | --details | --html]\nwombat report D_REF --html',
};
// Keep the inspected run in the heading. Only the requested slice belongs
// in the human view. Raw evidence and explicit field selections stay intact.
function reportView(result:Result<unknown>,id:string,flags:Set<string>){
  if(!result.data||typeof result.data!=='object')return result;
  const data:Record<string,unknown>={...result.data};
  const check=data.verification;
  let headline=result.summary;
  if(check&&typeof check==='object'&&'kind' in check&&'status' in check){
    const kind=check.kind==='static'?t('cli.report.static'):t('cli.report.behavior');
    headline=kind+' · '+display(String(check.status));
  }
  if(typeof data.criticalRegressions==='number'&&data.criticalRegressions>0)
    headline=t('cli.field.criticalRegressions')+' '+data.criticalRegressions+' · '+headline;
  if(typeof data.regressions==='number'&&data.regressions>0)
    headline+=' · '+t('cli.field.regressions')+' '+data.regressions;
  const detailed=flags.has('--details')||flags.has('--evidence');
  const reference=!detailed&&/^[a-f0-9-]{36,64}$/i.test(id)?id.slice(0,12)+'…':id;
  const lines=reviewLines(data,detailed);
  const summary=[...lines,lines.length&&data.stage?reference:reference+'  '+headline].join('\n');
  if(data.nativeTrial&&!detailed&&!flags.has('--diff')&&!flags.has('--usage')&&!flags.has('--tasks'))
    return {...result,summary,data:undefined};
  delete data.comparison;
  if(flags.has('--details'))return {...result,summary};
  const focus=flags.has('--tasks')?['tasks']:flags.has('--diff')?['unverifiedPaths','diff']:
    flags.has('--usage')?['sessions','elapsedMs','usage']:flags.has('--evidence')?['changeId','revision','verification','gaps','evidence']:undefined;
  if(focus)return {...result,summary,data:Object.fromEntries(focus.map(key=>[key,data[key]]))};
  const hidden=['id','evaluationId','runId','state','selection','verification','trial','stage'];
  if(data.stage&&lines.length)hidden.push('reason');
  if(data.reason==='RECHECK_PASSED')hidden.push('reason');
  return {...result,summary,data:Object.fromEntries(Object.entries(data).filter(([key])=>!hidden.includes(key)))};
}

export async function catalogCli(argv:string[]) {
  const root=argv[0] as keyof typeof help;
  const group=root!=='compare'&&root!=='report';
  const command=group?root+' '+argv[1]:root;
  const planning=command==='compare'||command==='suite run';
  if (argv.includes('--help')||argv.includes('-h')||group&&!argv[1]) {
    const leaf=group&&Object.hasOwn(commands,command);
    const usage=help[root].split('\n').filter(line=>!leaf||line.startsWith('wombat '+command+' ')||line==='wombat '+command);
    const list=group&&(!leaf||['task list','case list','lesson list','suite results','suite diff'].includes(command));
    const examples=root==='compare'?['wombat compare --suite api-checks --change ID --agent codex --model MODEL --repetitions 3 --dry-run']:[];
    const text=[leaf?'':t(`cli.catalog.help.${root}`),...usage.map(usageLines),...planning||!leaf&&root==='suite'?[t('cli.runOptions')]:[],...examples,t('cli.catalog.help'),
      list&&t('cli.catalog.lists'),!leaf&&moreCommands(subcommands(root))].filter(Boolean).join('\n');
    terminal().stdout.write((argv.includes('--json')?JSON.stringify({outputVersion:1,command:'wombat '+root,help:text,
      commands:[...Object.keys(commands).filter(k=>k.startsWith(root+' ')),...subcommands(root)],examples,next:[]}):text)+'\n');
    return 0;
  }
  if (!Object.hasOwn(commands,command)) invalidInput(root);
  const [count,keys,flags=[]]=commands[command];
  const options=parseOptions(argv.slice(group?2:1),['project','fields',...keys].map(k=>'--'+k),
    ['--jsonl',...planning?['--dry-run','--save-plan']:[],...flags.map(k=>'--'+k)],['--requires','--input','--expect','--preserve','--check']);
  const requestedId=options.positionals[0];
  const project=resolve(options.get('--project')??process.cwd());
  const dryRun=options.flags.has('--dry-run'),save=options.flags.has('--save-plan');
  if(dryRun&&(save||options.get('--fields')))invalidInput('--dry-run');
  const jsonl=options.flags.has('--jsonl');
  if (jsonl&&(options.json||!['task list','case list','suite results','suite diff','lesson list'].includes(command))) invalidInput('--jsonl');
  if (options.positionals.length!==count&&!(command==='task import'&&options.positionals.length===1)) invalidInput(root);
  if (flags.filter(k=>options.flags.has('--'+k)).length>1) invalidInput(root);
  return withCancellation(async signal=>{
    try {
      // Only a change reference created by a report carries the original run.
      const origin=command==='report'?lookup(project,requestedId,'C'):undefined;
      if(origin&&(!origin.report||options.get('--run')))invalidInput('report');
      if(['report','suite results','suite diff'].includes(command)){
        for(const [i,id] of options.positionals.entries()){
          const run=origin?.report??lookup(project,id,'R');
          if(!run)continue;
          if(run.runId&&(command!=='report'||options.get('--run')))invalidInput('--run');
          options.positionals[i]=run.id;
          if(run.runId)options.values.set('--run',[run.runId]);
        }
      }
      const pin=planning?lookup(project,options.get('--change'),'C'):undefined;
      if(pin){
        if(options.get('--revision'))invalidInput('--revision');
        options.values.set('--change',[pin.id]);
        options.values.set('--revision',[pin.revision]);
      }
      const fields=outputFields(command==='compare'&&(options.get('--case')||options.get('--suite'))?'suite run':command,options.get('--fields'));
      const reply=await catalog(command,options.positionals,
        new Map([...options.values].filter(([key])=>key!=='--fields').map(([key,values])=>[key.slice(2),values])),
        new Set([...flags.filter(key=>options.flags.has('--'+key)),...dryRun?['dry-run']:[]]),signal);
      if(origin&&(reply.kind!=='record'||reply.subject?.changeId!==origin.id||
        reply.subject.revision!==origin.revision||reply.subject.id!==origin.report?.id||
        reply.subject.runId!==origin.report.runId))invalidInput('report');
      let result:Result<unknown>=reply.kind==='preview'?previewResult(reply):reply.kind==='result'?action(reply.value):{status:reply.waiting?'waiting' as const:'completed' as const,summary:summary(command,reply.label),data:reply.data};
      if(planning&&!dryRun){
        if(!save)result=await execute(result,{project},signal,options.json,true);
        result=identify(result,project,options.json);
      }
      if(command==='report'&&options.flags.has('--html')){
        const ports=terminal().operations;
        const root=ports.projectRoot(project);
        const data=result.data as Record<string,unknown>;
        try{
          if(signal.aborted)throw new CoreError('CANCELLED','Cancelled');
          const snapshot=ports.saveSnapshot(root,offlineReport(data,ports.facts.digest(root)));
          result={...result,summary:t('cli.report.snapshot')+' '+snapshot,data:{id:data.id,runId:data.runId,snapshot}};
        }catch(error){
          if(signal.aborted)throw error;
          const {error:failure}=cliErrorOutput(error);
          const fallback=data.kind==='diagnosis'?[t('cli.report.diagnosisOffline'),projectCommand(project,'diagnose','issues',requestedId)]:
            [t('cli.report.offline'),projectCommand(project,'report',requestedId,...options.get('--run')?['--run',options.get('--run')!]:[],'--details')];
          const message=[failure.code==='POLICY_DENIED'?failure.message:'',...fallback].filter(Boolean).join('\n');
          printResult({status:'failed',summary:message,data:{...failure,message}},options.json);
          return 1;
        }
      }else if(command==='report'&&!options.json&&!fields)result=reportView(result,requestedId,options.flags);
      else if(command==='report'&&result.data&&typeof result.data==='object'&&'stage' in result.data){
        const lead=reviewLines(result.data,false);
        if(lead.length)result={...result,summary:lead.join('\n')};
      }
      if(reply.kind==='record'&&reply.review&&!options.flags.has('--html'))result=identify(result,project,options.json,reply.review,reply.subject);
      printResult(summarize(result),options.json,fields,jsonl,!planning&&!(command==='report'&&options.flags.has('--summary')&&!options.json),options.get('--project'));
      return executionExit(result.status);
    } catch (error) {
      const {error:failure}=cliErrorOutput(error,signal.aborted);
      printResult({status:'failed',summary:failure.message,data:failure},options.json||jsonl,undefined,false,false,options.get('--project'));
      return failure.code==='CANCELLED'?130:1;
    }
  });
}
