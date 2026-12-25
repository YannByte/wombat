import type {Result} from '../ports.js';
import type {Options} from '../ports.js';
import {workspaceCommand} from '../render/tasks.js';

// Start a newly prepared plan once. Never auto-resume a pause, failed
// segment, or handoff that needs an answer from the calling session.
export async function execute(result:Result<unknown>,options:Options,signal:AbortSignal,json:boolean,start:boolean,progress?:(phase:string)=>void){
  let token=options.continueToken;
  while(!signal.aborted&&result.next?.operation==='resume'){
    const {id,runId,continueToken}=result.next;
    if(!id||!(start&&result.status==='waiting'||result.status==='in_progress'&&continueToken&&continueToken!==token))break;
    start=false;
    token=continueToken;
    result=await workspaceCommand('resume',{project:options.project,value:id,runId,continueToken,stepBudgetMs:options.stepBudgetMs},{signal,progress},json);
  }
  return result;
}
