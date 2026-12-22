import type {Preview} from '@wombat/interface-cli';
import {CoreError,type OperationInput,type HarnessResult} from '@wombat/protocol';
import {localStorage} from '@wombat/storage';
import {readSuiteDefinition} from '@wombat/workspace';
import {suiteLimits,trialCost} from '@wombat/evaluation';
import {enforce} from './policy.js';

export function preview(data:Preview['data']):Preview{
  enforce('plan.preview',['read']);
  return {kind:'preview',data};
}

// Resolve the same case definitions without freezing inputs or creating runs.
// Only the selected trials are counted. Search and retries depend on execution.
export async function previewCases(project:string,call:(request:OperationInput)=>Promise<HarnessResult>,
  settings:{agent:string;model:string;reviewerModel?:string;maxSessions?:number;trialTimeoutMs?:number;timeoutMs?:number},
  scope:{suiteId?:string;caseId?:string;repetitions?:number;change?:string;diff?:string;mode?:string;paths?:string[];steps?:number;improverModel?:string;improverAgent?:string;reviewerAgent?:string}){
  enforce('plan.preview',['read']);
  const ids=scope.suiteId?readSuiteDefinition(localStorage().workspace.files,project,scope.suiteId).caseIds:[scope.caseId!];
  const tasks:string[]=[];
  let estimated=0;
  for(const caseId of ids){
    const result=await call({action:'case_get',project,caseId});
    if(result.kind!=='case'||!result.item||result.item.status!=='active')throw new CoreError('NO_MATCHING_CASES','Select an active case.');
    const item=result.item;
    tasks.push(item.title+' · '+item.target);
    const sides=scope.change?2:1;
    const cost=item.caseType==='skill_trigger'?trialCost(sides*(item.probes?.length??0),false,false):
      trialCost(sides,!!item.criteria?.some(c=>c.kind==='content'),!!scope.change&&!!item.blind);
    estimated+=cost.estimated*(scope.repetitions??1);
  }
  return preview({...scope,...settings,tasks,estimated:scope.mode?undefined:estimated,
    ...scope.mode?{}:suiteLimits(settings)});
}
