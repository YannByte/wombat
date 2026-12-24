import {lookup} from './references.js';
import {previewResult} from '../render/tasks.js';
import {moreCommands,usageLines} from './help.js';
import {historyHints,scopedHint} from './hints.js';
import {renderDiagnosis} from '../render/diagnose.js';
import {terminal,validateCommand} from '../session.js';
import {resolve} from 'node:path';
import {CoreError} from '../contracts.js';
import {t} from '../copy/index.js';
import {requestHarness} from '../session.js';
import {displayCheck} from './workspace-cli.js';
import {OUTPUT_BYTES} from '../render/output.js';
import {checkReference} from './finding.js';
import {readValue} from './detail-cli.js';
import {cliErrorOutput} from '../render/cli-error.js';
import {invalidInput,parseOptions,withCancellation} from './human-input.js';
import {flag,fieldKinds} from './routes.js';

export const diagnosisCommands={
  diagnose:['diagnose','','cwd configurationAgents agentVersions requiredInstructions generatedTargets sourceSkillRoots rules evidenceFile task candidate history sourceRefs receiptId model sessions mode maxTurns maxTokens taskTokens timeoutMs'],
  findings:['check_findings','','checkId findingId path rule status'],
  recheck:['recheck','[DIAGNOSIS_ID[:ISSUE_ID]]','checkId findingId'],
  show:['diagnosis_show','DIAGNOSIS_ID:ISSUE_ID','cursor'],
  issues:['diagnosis_issues','DIAGNOSIS_ID','cursor'],
  draft:['diagnosis_draft','DIAGNOSIS_ID:ISSUE_ID',''],
} as const;
function write(value:unknown,json:boolean){
  const output=(json?JSON.stringify(value):String(value).replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,''))+'\n';
  if(Buffer.byteLength(output)>OUTPUT_BYTES)throw new CoreError('OUTPUT_LIMIT','Output too large.');
  terminal().stdout.write(output);
}
function recoveryHints(error:unknown,code:string,project:string){
  const details=error instanceof CoreError?error.details:undefined;
  if(details&&typeof details==='object'){
    if(code==='HISTORY_REQUIRED'&&'agent' in details&&typeof details.agent==='string'&&/^[a-z][a-z0-9-]*$/.test(details.agent))
      return historyHints(details.agent,'window' in details&&details.window===true).map(({command})=>scopedHint(command,project));
    if(code==='BEHAVIOR_REQUIRED'&&'checkId' in details&&'findingId' in details&&
      typeof details.checkId==='string'&&typeof details.findingId==='string'&&
      /^[a-f0-9-]+$/.test(details.checkId)&&/^[a-f0-9]+$/.test(details.findingId)){
      const ref=details.checkId+':'+details.findingId;
      const repair='repairable' in details&&details.repairable===true;
      return [scopedHint(repair?'wombat improve --from '+ref:'wombat view '+ref,project)];
    }
  }
  return ['wombat diagnose --help'];
}
export async function diagnoseCli(argv:string[]){
  const sub=argv[0]&&!argv[0].startsWith('-')?argv[0]:'';
  if(sub&&(!Object.hasOwn(diagnosisCommands,sub)||sub==='diagnose'))invalidInput('diagnose');
  const [action,position,fields]=diagnosisCommands[(sub||'diagnose') as keyof typeof diagnosisCommands];
  const keys=['project',...fields.split(' ').filter(Boolean)];
  const option=(key:string)=>key==='sourceRefs'?'--source-ref':key==='receiptId'?'--receipt':flag(key);
  const many=(key:string)=>key==='sourceRefs'||fieldKinds[key]==='many';
  const options=parseOptions(argv.slice(sub?1:0),keys.map(option),sub?[]:['--dry-run'],keys.filter(many).map(option));
  const {json,positionals,get}=options;
  if(options.help){
    const command='wombat diagnose'+(sub?' '+sub:'');
    const children=sub?[]:Object.keys(diagnosisCommands).slice(1).map(k=>'diagnose '+k);
    const topic=sub as Exclude<keyof typeof diagnosisCommands,'diagnose'>;
    const usage=[command,position,...keys.map(k=>'['+option(k)+' VALUE'+(many(k)?'…':'')+']'),'[--json]'].filter(Boolean).join(' ');
    const help=[topic?t(`cli.diagnosis.help.${topic}`):t('cli.diagnosis.help'),usageLines(usage),
      '--project  '+t('cli.diagnosis.help.project'),
      ...keys.includes('cursor')?['--cursor  '+t('cli.diagnosis.help.cursor')]:[],
      ...sub?[]:['wombat diagnose review --help','--dry-run  '+t('cli.preview'),'--cwd  '+t('cli.diagnosis.help.cwd'),'--agent  '+t('cli.diagnosis.help.agent'),
        '--rule  '+t('cli.diagnosis.help.rule'),'--skill-root  '+t('cli.diagnosis.help.skill'),
        '--history  '+t('cli.diagnosis.help.history'),'--source-ref  '+t('cli.diagnosis.help.source'),
        '--receipt  '+t('cli.diagnosis.help.receipt'),
        '--model  '+t('cli.diagnosis.help.model'),'--sessions  '+t('cli.diagnosis.help.sessions'),t('cli.diagnosis.help.inquiry'),t('cli.diagnosis.help.defaults')],
      '--json  '+t('cli.diagnosis.help.json'),moreCommands(children)].filter(Boolean).join('\n');
    write(json?{outputVersion:1,command,help,commands:children,examples:[],next:[]}:help,json);
    return 0;
  }
  const project=resolve(get('--project')??process.cwd());
  const input:Record<string,unknown>={action,project};
  if(positionals.length&&(get('--check-id')||get('--finding-id')))
    throw new CoreError('INVALID_ARGUMENT',t('cli.diagnosis.error.mixed'));
  if(sub==='show'||sub==='draft'){
    if(positionals.length!==1||!positionals[0].includes(':'))
      throw new CoreError('INVALID_ARGUMENT',t('cli.diagnosis.error.issue'));
  }
  const ref=lookup(project,positionals[0],'D');
  if(ref)positionals[0]=ref.id+(ref.issueId?':'+ref.issueId:'');
  if(positionals.length){
    if(!position||positionals.length!==1)invalidInput('diagnose');
    const {checkId,findingId}=checkReference(positionals[0]);
    input.diagnosisId=checkId;
    if(findingId)input.issueId=findingId;
    if(action==='recheck')input.action='diagnosis_recheck';
  }
  for(const key of keys.slice(1)){
    const name=option(key),value=get(name);
    if(value===undefined)continue;
    if(key==='receiptId')input[key]=lookup(project,value,'U')?.id??value;
    else if(['sessions','maxTurns','maxTokens','taskTokens','timeoutMs'].includes(key)){
      if(!/^[1-9]\d*$/.test(value))throw new CoreError('INVALID_ARGUMENT',t('cli.diagnosis.error.sessionValue'));
      input[key==='sessions'?'maxSessions':key]=Number(value);
    }
    else input[key]=many(key)?options.all(name):fieldKinds[key]==='file'?readValue(value,name,false):value;
  }
  if(!validateCommand(input))invalidInput('diagnose --help');
  return withCancellation(async signal=>{
    try {
      if(options.flags.has('--dry-run')&&input.action==='diagnose'){
        const data=terminal().operations.previewDiagnosis(input);
        const result=previewResult({kind:'preview',data});
        write(json?{outputVersion:1,...result}:result.summary,json);
        return 0;
      }
      const result=await requestHarness(input,{signal});
      if(signal.aborted)throw new CoreError('CANCELLED','Cancelled');
      if(result.kind==='diagnosis'){
        const base={kind:'D' as const,id:result.diagnosisId,checkId:result.checkId};
        const offset=Number(get('--cursor')?.split('.')[0]??0);
        const indexed=!sub||sub==='issues';
        const ids=terminal().operations.references?.remember(project,[base,...indexed?result.issues.map((i,n)=>({
          ...base,position:offset+n+1,issueId:i.id,findingId:i.findingId})):[]]);
        if(ids&&ref?.position&&sub==='show')ids.push(ids[0]+':'+ref.position);
        write(renderDiagnosis(result,json,project,sub,ids),json);
      }
      else if(result.kind==='check')displayCheck(result,json,true);
      else throw new CoreError('PROTOCOL_ERROR','diagnose');
      return 0;
    } catch(error){
      const failure=cliErrorOutput(error,signal.aborted);
      const code=failure.error.code;
      const history=get('--history'),selected=get('--source-ref'),agents=options.all('--agent');
      const message=code==='CHECK_NOT_FOUND'&&'diagnosisId' in input?t('cli.diagnosis.error.diagnosis'):
        code==='FINDING_NOT_FOUND'&&'diagnosisId' in input?t('cli.diagnosis.error.missingIssue'):
        code==='CAPABILITY_UNAVAILABLE'&&(history||selected)?t('cli.diagnosis.error.source'):
        code!=='INVALID_ARGUMENT'?undefined:
        history&&selected?t('cli.diagnosis.error.scope'):
        get('--receipt')&&!history&&!selected?t('cli.diagnosis.error.receipt'):
        history&&!/^[1-9]\d*d$/.test(history)?t('cli.diagnosis.error.days'):
        (history||selected)&&!agents.length?t('cli.diagnosis.error.agent'):
        (history||selected)&&agents.length>1?t('cli.diagnosis.error.multi'):
        get('--model')&&!history&&!selected?t('cli.diagnosis.error.model'):
        get('--sessions')&&!get('--model')?t('cli.diagnosis.error.sessions'):
        get('--cursor')?t('cli.diagnosis.error.cursor'):selected?t('cli.diagnosis.error.ref'):undefined;
      if(message)failure.summary=failure.error.message=message;
      const next=recoveryHints(error,failure.error.code,project);
      if(json)write({...failure,next},true);
      else terminal().stderr.write([failure.summary,...message?[]:next.slice(0,1)].join('\n')+'\n');
      return failure.error.code==='CANCELLED'?130:1;
    }
  });
}
