import {mount,runRequest} from '@wombat/runtime';
import type {Operations} from '@wombat/interface-cli';
import {hostComparison} from '@wombat/evaluation';
import {comparatorTask} from '@wombat/scorer-standard';
import {ReflectionHandoff} from '@wombat/improvement';
import {handoffPlugin,localStorage,storagePlugin} from '@wombat/storage';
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
    await mount(ctx,[storagePlugin('evaluation',localStorage()),handoffPlugin]);
    return hostComparison(ctx.evaluationStorage,ctx.handoffFiles,project,input.id,input.runId,comparatorTask,reply);
  });
};
