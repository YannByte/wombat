import {mount,runRequest} from '@wombat/runtime';
import {CoreError} from '@wombat/runtime/contracts';
import type {Operations} from '@wombat/interface-cli';
import {diagnosisReaderPlugin} from '@wombat/diagnosis';
import {hostComparison} from '@wombat/evaluation';
import {comparatorTask} from '@wombat/scorer-standard';
import {ReflectionHandoff} from '@wombat/improvement';
import {handoffPlugin,localStorage,storagePlugin} from '@wombat/storage';
import {workspaceAgents} from './agents.js';
import {enforce} from './policy.js';
import {runHarness} from './harness.js';

export const review:Operations['review']=async (input,signal)=>{
  const {project,reply}=input;
  enforce(input.kind+'.review',['read','asset']);
  if(input.kind==='reflection'){
    try{return {...await runHarness(input.request,{signal,reflection:{reply}})};}
    catch(error){
      if(error instanceof ReflectionHandoff)return {handoff:error.handoff};
      throw error;
    }
  }
  return runRequest(signal,async ctx=>{
    if(input.kind==='eval'){
      await mount(ctx,[storagePlugin('evaluation',localStorage()),handoffPlugin]);
      return hostComparison(ctx.evaluationStorage,ctx.handoffFiles,project,input.id,input.runId,comparatorTask,reply);
    }
    const {agent,stage,execution,id}=input;
    await mount(ctx,[storagePlugin('diagnosis',localStorage()),diagnosisReaderPlugin,handoffPlugin,...workspaceAgents([agent])]);
    const source=ctx.workspaceAgent.history?.(agent);
    if(!source)throw new CoreError('CAPABILITY_UNAVAILABLE','Missing task source');
    return ctx.diagnosisReader.service.attribution(project,id,execution,agent,source,ctx.handoffFiles,stage,reply);
  });
};
