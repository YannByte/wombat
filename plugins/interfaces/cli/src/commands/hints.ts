import type {DiagnosisResult} from '@wombat/protocol';
import {projectCommand} from './command.js';
export function historyHints(agent:string,window:boolean){
  const start='wombat diagnose --agent '+agent;
  return [...window?[start+' --history 30d']:[],start+' --source-ref REF'];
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

export function diagnosisCommands(value:DiagnosisResult,project:string){
  const {history,diagnosisId,cursor}=value;
  const next:string[]=[];
  if(cursor){
    const args=value.details?['show',diagnosisId+':'+value.issues[0].id]:['issues',diagnosisId];
    next.push(projectCommand(project,'diagnose',...args,'--cursor',cursor));
  }
  if(history.status==='not_requested'||history.status==='unavailable'){
    for(const scope of value.scope){
      for(const hint of historyHints(scope.agent,scope.window&&history.status!=='unavailable'))
        next.push(scopedHint(hint,project));
    }
  }
  if(value.check)next.push(projectCommand(project,'diagnose','recheck',diagnosisId));
  if(value.draft&&history.agent&&!value.draft.missing.includes('SOURCE_UNAVAILABLE'))
    next.push(projectCommand(project,'improve','GOAL','PATH','--from-issue',diagnosisId+':'+value.issues[0].id,
      '--mode','suggest','--executor-agent',history.agent));
  return next;
}
