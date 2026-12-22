import {references} from './references.js';
import {mount,runRequest} from '@wombat/runtime';
import type {Operations,Terminal} from '@wombat/interface-cli';
import {CoreError} from '@wombat/protocol';
import {enforce} from './policy.js';
import {reviewer,evaluationBudget,executionStatus,outcomes} from '@wombat/evaluation';
import {improverProfile,improvementBudget} from '@wombat/improvement';
import metadata from '../../package.json' with {type:'json'};

export const operations:Operations={
  references,
  request:async(...args)=>(await import('./harness.js')).runHarness(...args),
  task:async(...args)=>(await import('./entry.js')).workspaceCommand(...args),
  catalog:async(...args)=>(await import('./catalog.js')).catalog(...args),
  reviewInput:async(...args)=>(await import('./review.js')).reviewInput(...args),
  saveHumanReview:async(...args)=>(await import('./review.js')).saveHumanReview(...args),
  facts:{reviewer,evaluationBudget,executionStatus,outcomes,improverProfile,improvementBudget},
  async maintenance(request,signal){
    const {maintenancePlugin}=await import('@wombat/maintenance');
    const {action}=request;
    enforce('maintenance.'+action,action==='doctor'?['read']:action==='check'?['read','execute']:['read','execute','write']);
    return runRequest(signal,async ctx=>{
      await mount(ctx,[maintenancePlugin(action,{entryFile:process.argv[1],version:metadata.version,envPath:process.env.PATH??''})]);
      return ctx.maintenance(request);
    });
  },
};

type Component=Parameters<typeof mount>[1][number];
export async function start(frontend:Component|undefined,args:string[],terminal:Omit<Terminal,'operations'>,ports=operations) {
  if(!frontend)throw new CoreError('CAPABILITY_UNAVAILABLE','Missing interface plugin');
  return runRequest(undefined,async ctx=>{
    await mount(ctx,[frontend]);
    if(!ctx.get('frontend'))throw new CoreError('CAPABILITY_UNAVAILABLE','Missing interface service');
    return ctx.frontend(args,{...terminal,operations:ports});
  });
}
