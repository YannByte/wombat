import {identify} from './references.js';
import {usageLines} from './help.js';
import {label,t} from '../copy/index.js';
import {terminal} from '../session.js';
import { randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { resolve } from 'node:path';
import { CoreError, validateCommand, type HarnessResult } from '@wombat/protocol';
import { displayCheck } from './workspace-cli.js';
import {present} from '../render/tasks.js';
import {requestHarness} from '../session.js';
import { cliErrorOutput } from '../render/cli-error.js';
import { invalidInput, parseOptions, withCancellation } from './human-input.js';
import { executionExit, OUTPUT_BYTES, printResult } from '../render/output.js';
import { flag,fieldKinds, routes } from './routes.js';

// Files contain one named value. They cannot select a command or supply sibling flags.
export function readValue(path:string, name:string, text:boolean) {
  let fd:number|undefined;
  try {
    fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    const stat=fstatSync(fd);
    if (!stat.isFile()||stat.size>1024*1024) invalidInput(name);
    const bytes=Buffer.alloc(stat.size+1);
    let count=0;
    while (count<bytes.length) {
      const n=readSync(fd,bytes,count,bytes.length-count,null);
      if (!n) break;
      count+=n;
    }
    if (count!==stat.size) invalidInput(name);
    const value=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes.subarray(0,count));
    return text?value:JSON.parse(value);
  } catch {return invalidInput(name);}
  finally {if (fd!==undefined) closeSync(fd);}
}

function display(result:HarnessResult,json:boolean,project?:string) {
  if (json) {
    const encoded=JSON.stringify(result)+'\n';
    if (Buffer.byteLength(encoded)>OUTPUT_BYTES) throw new CoreError('OUTPUT_LIMIT','OUTPUT_LIMIT');
    terminal().stdout.write(encoded);
    return;
  }
  switch (result.kind) {
    case 'change': {
      const summary=[t('cli.task.state',{state:label(result.status),id:result.changeId}),
        t('cli.native.review',{revision:result.revision,activation:result.activationVersion}),
        result.receiptId&&result.status==='applied'&&t('cli.receipt',{id:result.receiptId}),
        result.unverifiedPaths?.length?t('cli.native.unverified',{paths:result.unverifiedPaths.join(', ')}):'',
        ...result.diff&&result.status==='proposed'?[t('cli.native.viewDiff'),result.diff]:[]].filter(Boolean).join('\n');
      return printResult(identify({status:'completed',summary,data:result},result.project,false),false,undefined,false,false);
    }
    case 'check': return displayCheck(result,false,true);
    case 'evaluation': case 'improvement': case 'exploration': case 'suite':
      return printResult(present(result),false,undefined,false,false,project);
    case 'case': case 'lesson': {
      const records=result.kind==='lesson'?result.lessons:result.item?[result.item]:result.cases;
      const data=records.map(row=>Object.fromEntries(Object.entries(row).filter(
        ([key])=>['caseId','lessonId','revision','title','topic','status','health'].includes(key))));
      return printResult({status:'completed',summary:t(result.kind==='case'?'cli.native.casesCount':'cli.native.lessons',{count:data.length}),data},false);
    }
  }
  const record=result.kind==='assessment'?result.reference:result;
  const data=Object.fromEntries(Object.entries(record).filter(([k,v])=>
    /Id$|^(status|state|revision|activationVersion|reason|gap|reportPath|continueToken)$/.test(k)&&typeof v!=='object'));
  printResult({status:'completed',summary:t('cli.result',{kind:label(result.kind)}),data},false);
}

function description(name:keyof typeof routes){
  switch(name){
    case 'eval pause':
    case 'explore pause':
    case 'suite pause':return t('cli.task.help.pause');
    case 'eval cancel':
    case 'explore cancel':
    case 'suite cancel':return t('cli.task.help.cancel');
    case 'eval resume':
    case 'improve resume':
    case 'suite resume':return t('cli.route.resume');
    case 'eval status':
    case 'explore status':
    case 'improve status':
    case 'suite status':return t('cli.route.status');
    case 'eval stop':
    case 'explore stop':
    case 'improve stop':
    case 'suite stop':return t('cli.task.help.stop');
    default:return t(`cli.route.${name}`);
  }
}

export async function detailCli(name:keyof typeof routes, argv:string[]) {
  const {action,required,optional}=routes[name];
  const keys=[...required,...optional];
  const options=parseOptions(argv,keys.filter(k=>fieldKinds[k]!=='boolean').map(flag),
    keys.filter(k=>fieldKinds[k]==='boolean').map(flag),keys.filter(k=>fieldKinds[k]==='many').map(flag));
  if (options.help) {
    const format=(k:string)=>flag(k)+(fieldKinds[k]==='boolean'?'':fieldKinds[k]==='many'?' VALUE…':' VALUE');
    const usage=['wombat '+name,...required.map(format),...optional.map(k=>'['+format(k)+']'),'[--json]'].join(' ');
    const help=[description(name),usageLines(usage),t('cli.fields')].join('\n');
    terminal().stdout.write((options.json?JSON.stringify({outputVersion:1,command:'wombat '+name,help,commands:[],examples:[],next:[]}):help)+'\n');
    return 0;
  }
  if (options.positionals.length) invalidInput(name);
  const input:Record<string,unknown>={action};
  for (const key of keys) {
    const option=flag(key),value=options.get(option),kind=fieldKinds[key];
    if (kind==='boolean'&&options.flags.has(option)) input[key]=true;
    else if (value===undefined) {
      if (required.includes(key)) invalidInput(option);
    } else if (kind==='many') input[key]=options.all(option);
    else if (kind==='file'||kind==='text') input[key]=readValue(value,option,kind==='text');
    else if (kind==='integer') input[key]=/^\d+$/.test(value)?Number(value):invalidInput(option);
    else if (kind==='hash'&&value==='absent') input[key]=null;
    else input[key]=key==='project'?resolve(value):value;
  }
  if (keys.includes('project')&&!(action==='evaluation_plan'&&input.changeId||
      action==='improvement_start'&&input.baseline||action==='reflection'&&!input.source)) input.project??=process.cwd();
  if (keys.includes('requestId')&&(action!=='improvement_start'||input.baseline)) input.requestId??=randomUUID();
  if (!validateCommand(input)) invalidInput('wombat '+name+' --help');
  return withCancellation(async signal=>{
    try {
      const result=await requestHarness(input,{signal});
      if (signal.aborted) throw new CoreError('CANCELLED','CANCELLED');
      display(result,options.json,options.get('--project'));
      if (['suite_run','suite_resume','evaluation_run','evaluation_resume','evaluation_rerun'].includes(action)) {
        return executionExit(present(result).status);
      }
      return 0;
    } catch (error) {
      const failure=cliErrorOutput(error,signal.aborted);
      if (options.json) terminal().stdout.write(JSON.stringify(failure)+'\n');
      else terminal().stderr.write(failure.error.message+'\n');
      return failure.error.code==='CANCELLED'?130:1;
    }
  });
}
