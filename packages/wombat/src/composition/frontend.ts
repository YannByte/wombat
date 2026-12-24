import {report} from './report.js';
import {previewDiagnosis} from '@wombat/diagnosis';
import {previews} from './preview.js';
import {validate as validateRequest} from '../generated/validate-command.js';
import {localStorage} from '@wombat/storage';
import {currentAgent,isAgent,layouts,providers,supportsTaskExecution} from './agents.js';
import {changeDiff,definition,matchingCases,readMaterial,validateCriterion} from '@wombat/workspace';
import {references} from './references.js';
import {digest,scopedId,mount,runRequest} from '@wombat/runtime';
import type {Operations,Terminal} from '@wombat/interface-cli';
import {CoreError} from '@wombat/runtime/contracts';
import {enforce} from './policy.js';
import {uuid,suiteRows,suiteDiff,reviewer,evaluationBudget,executionStatus,outcomes} from '@wombat/evaluation';
import {improverProfile,improvementBudget,proposalBudget} from '@wombat/improvement';
import metadata from '../../package.json' with {type:'json'};

export const operations:Operations={
  references,validateRequest,report,
  trial:async(...args)=>(await import('./trial.js')).trial(...args),
  review:async(...args)=>(await import('./reviews.js')).review(...args),
  request:async(...args)=>(await import('./harness.js')).runHarness(...args),
  withRequests:async(query,invoke)=>(await import('./harness.js')).withHarness(query,invoke),
  currentAgent,isAgent,supportsTaskExecution,
  instructionTarget:id=>providers[id].layout.instructionTarget,
  projectRoot:project=>localStorage().entry.files.projectRoot(project),
  saveSnapshot(project,html){enforce('report.snapshot',['read','export']);return localStorage().entry.files.saveSnapshot(project,html);},
  checkPreview:()=>enforce('plan.preview',['read']),
  previewDiagnosis(input) {
    enforce('plan.preview',['read']);
    return previewDiagnosis(input);
  },
  ...previews,
  material(project,name,optional) {
    enforce('material.read',['read']);
    return readMaterial(localStorage().workspace.files,project,layouts.flatMap(item=>item.skillDirectories),name,optional);
  },
  reviewInput:async(...args)=>(await import('./review.js')).reviewInput(...args),
  saveHumanReview:async(...args)=>(await import('./review.js')).saveHumanReview(...args),
  facts:{digest,scopedId,changeDiff,definition,matchingCases,validateCriterion,uuid,suiteRows,suiteDiff,reviewer,evaluationBudget,executionStatus,outcomes,improverProfile,improvementBudget,proposalBudget},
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
