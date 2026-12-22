import {historyHints,scopedHint} from './hints.js';
import {renderDiagnosis} from '../render/diagnose.js';
import {terminal} from '../session.js';
import {resolve} from 'node:path';
import {CoreError,validateCommand} from '@wombat/protocol';
import {t} from '../copy/index.js';
import {requestHarness} from '../session.js';
import {displayCheck} from './workspace-cli.js';
import {OUTPUT_BYTES} from '../render/output.js';
import {checkReference} from './finding.js';
import {readValue} from './detail-cli.js';
import {cliErrorOutput} from '../render/cli-error.js';
import {invalidInput,parseOptions,withCancellation} from './human-input.js';
import {flag,fieldKinds} from './routes.js';

const commands={
  diagnose:['diagnose','','cwd configurationAgents agentVersions requiredInstructions generatedTargets sourceSkillRoots rules evidenceFile task candidate history sourceRefs model sessions'],
  findings:['check_findings','','checkId findingId path rule status'],
  recheck:['recheck','[DIAGNOSIS_ID[:ISSUE_ID]]','checkId findingId'],
  show:['diagnosis_show','DIAGNOSIS_ID:ISSUE_ID','cursor'],
  issues:['diagnosis_issues','DIAGNOSIS_ID','cursor'],
  draft:['diagnosis_draft','DIAGNOSIS_ID:ISSUE_ID',''],
};
function write(value:unknown,json:boolean){
  const output=(json?JSON.stringify(value):String(value).replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,''))+'\n';
  if(Buffer.byteLength(output)>OUTPUT_BYTES)throw new CoreError('OUTPUT_LIMIT','Output too large.');
  terminal().stdout.write(output);
}
function recoveryHints(error:unknown,code:string,project:string){
  const details=error instanceof CoreError?error.details:undefined;
  if(details&&typeof details==='object'){
    if(code==='HISTORY_REQUIRED'&&'agent' in details&&typeof details.agent==='string'&&/^[a-z][a-z0-9-]*$/.test(details.agent))
      return historyHints(details.agent,'window' in details&&details.window===true).map(cmd=>scopedHint(cmd,project));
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
  if(sub&&(!Object.hasOwn(commands,sub)||sub==='diagnose'))invalidInput('diagnose');
  const [action,position,fields]=commands[(sub||'diagnose') as keyof typeof commands];
  const keys=['project',...fields.split(' ').filter(Boolean)];
  const option=(key:string)=>key==='sourceRefs'?'--source-ref':flag(key);
  const many=(key:string)=>key==='sourceRefs'||fieldKinds[key]==='many';
  const options=parseOptions(argv.slice(sub?1:0),keys.map(option),[],keys.filter(many).map(option));
  const {json,positionals,get}=options;
  if(options.help){
    const command='wombat diagnose'+(sub?' '+sub:'');
    const children=sub?[]:Object.keys(commands).slice(1).map(k=>'diagnose '+k);
    const help=[command,position,...keys.map(k=>'['+option(k)+' VALUE'+(many(k)?'…':'')+']'),'[--json]'].filter(Boolean).join(' ')+
      (sub?'':'\n'+t('cli.diagnosis.help')+'\n'+children.map(k=>'wombat '+k+' --help').join('\n'));
    write(json?{outputVersion:1,command,help,commands:children,examples:[],next:[]}:help,json);
    return 0;
  }
  const project=resolve(get('--project')??process.cwd());
  const input:Record<string,unknown>={action,project};
  if(positionals.length){
    if(!position||positionals.length!==1||get('--check-id')||get('--finding-id'))invalidInput('diagnose');
    const {checkId,findingId}=checkReference(positionals[0]);
    input.diagnosisId=checkId;
    if(findingId)input.issueId=findingId;
    if(action==='recheck')input.action='diagnosis_recheck';
  }
  for(const key of keys.slice(1)){
    const name=option(key),value=get(name);
    if(value===undefined)continue;
    if(key==='sessions')input.maxSessions=/^[1-9]\d*$/.test(value)?Number(value):invalidInput(name);
    else input[key]=many(key)?options.all(name):fieldKinds[key]==='file'?readValue(value,name,false):value;
  }
  if(!validateCommand(input))invalidInput('diagnose --help');
  return withCancellation(async signal=>{
    try {
      const result=await requestHarness(input,{signal});
      if(signal.aborted)throw new CoreError('CANCELLED','Cancelled');
      if(result.kind==='diagnosis')write(renderDiagnosis(result,json,project),json);
      else if(result.kind==='check')displayCheck(result,json,true);
      else throw new CoreError('PROTOCOL_ERROR','diagnose');
      return 0;
    } catch(error){
      const failure=cliErrorOutput(error,signal.aborted);
      const next=recoveryHints(error,failure.error.code,project);
      if(json)write({...failure,next},true);
      else terminal().stderr.write(failure.summary+'\n'+next.join('\n')+'\n');
      return failure.error.code==='CANCELLED'?130:1;
    }
  });
}
