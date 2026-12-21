import {isAbsolute,relative,resolve} from 'node:path';
import {CoreError,validateCommand,type DiagnosisResult} from '@wombat/protocol';
import {t} from '@wombat/protocol/locale';
import {requestHarness} from './composition/index.js';
import {displayCheck} from './workspace-cli.js';
import {OUTPUT_BYTES,commandText} from './output.js';
import {checkReference} from './finding.js';
import {readValue} from './detail-cli.js';
import {cliErrorOutput} from './cli-error.js';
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
  process.stdout.write(output);
}
function display(value:DiagnosisResult,json:boolean,project:string){
  const {history,analysis}=value;
  const summary=t('cli.diagnosis.summary',{id:value.diagnosisId,check:value.checkId,total:value.total,
    history:history.status,tasks:history.completed,trials:history.trials??0,model:analysis.status,sessions:analysis.sessions});
  const list=value.details?'show '+value.diagnosisId+':'+value.issues[0].id:'issues '+value.diagnosisId;
  const next=value.cursor?['wombat diagnose '+list+' --cursor '+value.cursor]:[];
  const agent=history.agent??value.check?.configurationAgents[0]??'codex';
  if(history.status==='not_requested'||history.status==='unavailable')
    next.push('wombat diagnose --agent '+agent+' --history 30d','wombat diagnose --agent '+agent+' --source-ref REF');
  if(value.check)next.push('wombat diagnose recheck '+value.diagnosisId);
  const hint=(s:string)=>project===process.cwd()?s:commandText([...s.split(' ').slice(1),'--project',project]);
  if(json)return write({outputVersion:1,status:'completed',summary,data:value,next:[...value.issues.flatMap(i=>i.next),...next].map(hint)},true);
  function location(source:string){
    if(!isAbsolute(source))return source;
    const path=relative(project,source);
    return path.startsWith('..')||isAbsolute(path)?'[external]':path||'.';
  }
  const lines=[summary,value.partial?t('cli.diagnosis.partial'):'',analysis.model,
    ...history.outcomes.map(o=>o.outcome+' '+o.tasks),history.from&&[history.from,history.until,history.zone].join(' .. '),
    value.check?.configurationAgents.join(', ')??history.agent,...history.excluded.map(e=>e.reason+' '+e.count),
    t('cli.diagnosis.coverage',{version:value.taxonomy}),
    ...value.coverage.filter(c=>c.staticRules.length||c.historySteps||c.attributed).map(c=>
      [c.layer,c.staticRules.join(', '),history.status!=='not_requested'?
        t('cli.diagnosis.counts',{steps:c.historySteps,attributed:c.attributed}):''].filter(Boolean).join('  ')),
    ...value.issues.flatMap(i=>[value.diagnosisId+':'+i.id+'  '+i.severity+'  '+i.title,
      i.basis+'  '+(i.comparable?i.affected+'/'+i.comparable:''),
      ...i.diagnoses.length?[t('cli.diagnosis.impact',{retries:i.retries,unknown:i.inconclusive}),
        ...i.flaws.map(f=>value.diagnosisId+':'+f.id+'  '+f.mechanism+'  '+f.tasks+'  '+f.layers.join(', ')),
        ...value.details?i.counterexamples.map(id=>t('cli.diagnosis.counterexample',{id})):[]]:[],
      ...i.next.map(hint)]),value.additionalCritical?t('cli.diagnosis.critical',{count:value.additionalCritical}):'',
    ...value.check?.findings.filter(f=>value.issues.some(i=>i.findingId===f.id)).flatMap(f=>
      [f.agent+' '+f.rule+' '+location(f.subject),...f.evidence.map(e=>[location(e.source),e.line].filter(Boolean).join(':'))])??[],
    ...value.details?.flatMap(d=>[d.expectation,d.observation,d.reason,d.mechanism,d.test,d.source,d.version,d.ended,d.outcome,
      ...d.responsibilities?.map(a=>[a.layer,a.mechanism,a.reason,a.anchor,...a.steps].join(' '))??[],
      ...d.steps.flatMap(s=>[[s.id,s.action,s.result,s.verdict,s.started,s.ended,s.locations.join(',')].join(' '),
        ...s.calls?.map(c=>[c.id,c.action,c.result,c.exit,c.transport,c.locations.join(',')].join(' '))??[]]),...d.gaps])??[],
    ...value.draft?[t('cli.diagnosis.preview'),value.draft.prompt,...value.draft.criteria,...value.draft.missing]:[],
    ...value.gaps,...next.map(hint)];
  write(lines.filter(Boolean).join('\n'),false);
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
      if(result.kind==='diagnosis')display(result,json,project);
      else if(result.kind==='check')displayCheck(result,json,true);
      else throw new CoreError('PROTOCOL_ERROR','diagnose');
      return 0;
    } catch(error){
      const failure=cliErrorOutput(error,signal.aborted);
      const next=failure.error.code==='HISTORY_REQUIRED'?['wombat diagnose --agent AGENT --history 30d']:['wombat diagnose --help'];
      if(json)write({...failure,next},true);
      else process.stderr.write(failure.summary+'\n'+next[0]+'\n');
      return failure.error.code==='CANCELLED'?130:1;
    }
  });
}
