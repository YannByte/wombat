import {entryComparison} from '@wombat/improver-harness2';
import {verificationService} from '@wombat/improvement';
import {report} from './report.js';
import {lstatSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {latestDiagnosis,previewDiagnosis} from '@wombat/diagnosis';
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
  verification:verificationService({
    entryComparison,
    material:(project,name)=>operations.material(project,name),
    async request(input,query){
      const result=await operations.request(input,query);
      if(result.kind==='case'||result.kind==='evaluation'||result.kind==='suite'||result.kind==='exploration')return result;
      throw new CoreError('PROTOCOL_ERROR','Unexpected verification result.');
    },
  }),
  home(cwd,selection){
    enforce('home.read',['read']);
    const storage=localStorage();
    let project=selection;
    if(!project){
      let dir=cwd;
      for(;;){
        const git=lstatSync(join(dir,'.git'),{throwIfNoEntry:false});
        if(git?.isDirectory()||git?.isFile()){project=dir;break;}
        if(dirname(dir)===dir)return;
        dir=dirname(dir);
      }
    }
    project=storage.entry.files.projectRoot(project);
    return {project,latest:latestDiagnosis(storage.diagnosis,project)};
  },
  trial:async(...args)=>(await import('./trial.js')).trial(...args),
  review:async(...args)=>(await import('./reviews.js')).review(...args),
  request:async(...args)=>(await import('./harness.js')).runHarness(...args),
  withRequests:async(query,invoke)=>(await import('./harness.js')).withHarness(query,invoke),
  currentAgent,isAgent,supportsTaskExecution,
  instructionTarget:id=>providers[id].layout.instructionTarget,
  projectRoot:project=>localStorage().entry.files.projectRoot(project),
  saveSnapshot(project,html){enforce('report.snapshot',['read','export']);return localStorage().entry.files.saveSnapshot(project,html);},
  checkPreview:()=>enforce('plan.preview',['read']),
  async previewRepair(source,signal){
    return (await import('./harness.js')).withHarness({signal},async({inspectRepair})=>{
      const edit=await inspectRepair(source);
      if(edit)return changeDiff(edit.path,source.project,edit);
    });
  },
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
