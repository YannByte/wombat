import {terminal} from '../session.js';
import type {Preview} from '../ports.js';
import {CoreError,type AgentId,type OperationInput,type HarnessResult} from '../contracts.js';

export function preview(data:Preview['data']):Preview{
  terminal().operations.checkPreview();
  return {kind:'preview',data};
}

// Resolve the same case definitions without freezing inputs or creating runs.
// Only the selected trials are counted. Search and retries depend on execution.
export async function previewCases(project:string,call:(request:OperationInput)=>Promise<HarnessResult>,
  settings:{agent:AgentId;model:string;reviewerModel?:string;maxSessions?:number;trialTimeoutMs?:number;timeoutMs?:number},
  scope:{candidate?:{project:string;path:string};revision?:string;suiteId?:string;caseId?:string;repetitions?:1|3|5;change?:string;diff?:string;mode?:string;paths?:string[];steps?:number;improverModel?:string;improverAgent?:string;reviewerAgent?:string}){
  terminal().operations.checkPreview();
  const {suiteCases,previewSuite}=terminal().operations;
  const ids=scope.suiteId?suiteCases(project,scope.suiteId):[scope.caseId!];
  const cases=[];
  for(const caseId of ids){
    const result=await call({action:'case_get',project,caseId});
    if(result.kind!=='case')throw new CoreError('PROTOCOL_ERROR','Missing case result.');
    cases.push(result);
  }
  const {candidate,...selection}=scope;
  const {rows,...budget}=await previewSuite({...settings,repetitions:scope.repetitions,cases,candidate},terminal().signal);
  if(!scope.mode&&rows.every(row=>row.repetitions===rows[0].repetitions))selection.repetitions=rows[0]?.repetitions;
  const tasks=rows.map(row=>row.title+' · '+row.target);
  const skipped=rows.flatMap(row=>row.reason?[row.reason]:[]);
  return preview({...selection,...settings,tasks,...candidate?{rows}:{},...skipped.length?{skipped}:{},...scope.mode?{}:budget});
}
