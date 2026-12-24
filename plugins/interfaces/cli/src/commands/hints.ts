import type {DiagnosisResult} from '../contracts.js';
import {t} from '../copy/index.js';
import {projectCommand} from './command.js';
export function historyHints(agent:string,window:boolean){
  const start='wombat diagnose --agent '+agent;
  return [...window?[{label:t('cli.diagnosis.action.history'),command:start+' --history 30d'}]:[],
    {label:t('cli.diagnosis.action.select'),command:start+' --source-ref REF'}];
}
export function scopedHint(command:string,project:string){
  return projectCommand(project,...command.split(' ').slice(1));
}

export function issueCommands(result:DiagnosisResult,issue:DiagnosisResult['issues'][number],project:string){
  const ref=result.diagnosisId+':'+issue.id;
  return issue.next.map(operation=>{
    switch(operation){
      case 'diagnosis_show':return projectCommand(project,'diagnose','show',ref);
      case 'diagnosis_draft':return projectCommand(project,'diagnose','draft',ref);
      case 'improvement_start':return projectCommand(project,'improve','--from',result.checkId+':'+issue.findingId);
      default:throw new Error('Invalid diagnosis operation');
    }
  });
}

export function diagnosisActions(value:DiagnosisResult,project:string){
  const {history,diagnosisId,cursor}=value;
  const next:{label:string;command:string;kind?:'recheck'|'select'}[]=[];
  const add=(label:string,command:string)=>next.push({label,command});
  const focus=value.priority?.focus;
  if(focus)add(t('cli.diagnosis.action.show'),projectCommand(project,'diagnose','show',diagnosisId+':'+focus.issueId));
  if(value.check&&value.issues.some(i=>i.category==='signal'))
    add(t('cli.diagnosis.action.records'),projectCommand(project,'diagnose','issues',diagnosisId));
  if(cursor){
    const args=value.details?['show',diagnosisId+':'+value.issues[0].id]:['issues',diagnosisId];
    add(t('cli.diagnosis.action.more'),projectCommand(project,'diagnose',...args,'--cursor',cursor));
  }
  if(history.agent&&history.excluded.some(e=>e.reason==='BYTE_LIMIT')){
    const [select]=historyHints(history.agent,false);
    next.push({kind:'select',label:select.label,command:scopedHint(select.command,project)});
  }
  if(history.status==='not_requested'||history.status==='unavailable'){
    for(const scope of value.scope){
      const window=scope.window&&history.status!=='unavailable';
      for(const hint of historyHints(scope.agent,window))add(hint.label,scopedHint(hint.command,project));
    }
  }
  if(value.check)next.push({kind:'recheck',label:t('cli.diagnosis.action.recheck'),command:projectCommand(project,'diagnose','recheck',diagnosisId)});
  if(value.draft&&history.agent&&!value.draft.missing.includes('SOURCE_UNAVAILABLE'))
    add(t('cli.diagnosis.action.suggest'),projectCommand(project,'improve','GOAL','PATH','--from-issue',diagnosisId+':'+value.issues[0].id,
      '--mode','suggest','--agent',history.agent));
  return next;
}
