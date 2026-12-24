import {mount,runRequest,scopedId} from '@wombat/runtime';
import {CoreError} from '@wombat/runtime/contracts';
import {instructionTrial,instructionReport,trialSearch,trialPlugin} from '@wombat/evaluation';
import {localStorage,storagePlugin} from '@wombat/storage';
import {standardPlugin} from '@wombat/evaluator-standard';
import {judgeOutput,deterministicPlugin} from '@wombat/scorer-standard';
import {localEnvironmentPlugin} from '@wombat/environment-local';
import {supportsInstructionTrial} from '@wombat/agent-codex';
import {workspacePlugin} from '@wombat/workspace';
import type {Operations} from '@wombat/interface-cli';
import {layouts,providers,sessionsFor} from './agents.js';
import {enforce,scopeFor} from './policy.js';


export const trial:Operations['trial']=async (verb,body,signal)=>{
  const name='trial '+verb;
  const write=verb==='start'||verb==='next'||verb==='cancel';
  enforce(name,write?verb==='next'?['read','asset','execute','model']:['read','asset']:['read']);
  if(body.project!==undefined&&typeof body.project!=='string')throw new CoreError('INVALID_ARGUMENT','Invalid project.');
  const storage=localStorage();
  const project=storage.entry.files.projectRoot(body.project??process.cwd());
  if(verb==='find'){
    if(body.goal!==undefined&&typeof body.goal!=='string'||body.target!==undefined&&typeof body.target!=='string')
      throw new CoreError('INVALID_ARGUMENT','Use the goal or path.');
    const records=trialSearch(storage.evaluation,project,body.goal,body.target);
    return runRequest(signal,async ctx=>{
      await mount(ctx,[storagePlugin('workspace',storage),workspacePlugin(scopeFor,layouts)]);
      return {records:records.map(r=>({...r,...ctx.workspace.service.revisionState(project,r.changeId,r.revision)}))};
    });
  }
  if(verb==='status'){
    const value=typeof body.id==='string'&&scopedId.test(body.id)&&instructionReport(storage.evaluation,project,body.id);
    if(!value)throw new CoreError('EVALUATION_NOT_FOUND','Check the project and trial.');
    return value;
  }
  return runRequest(signal,async ctx=>{
    await mount(ctx,[storagePlugin('workspace',storage),workspacePlugin(scopeFor,layouts),storagePlugin('evaluation',storage),
      standardPlugin,deterministicPlugin,localEnvironmentPlugin(verb==='next'),providers.codex,
      sessionsFor('codex',{}, {task:verb==='next',skill:false}),...verb==='next'?[trialPlugin]:[]]);
    return instructionTrial(ctx.evaluationStorage,{workspace:ctx.workspace.service,supports:supportsInstructionTrial,method:ctx.evaluator,
      agent:ctx.sessionChecks.binding('codex'),execute:verb==='next'?ctx.runTrial:undefined,
      checkPolicy:(model,sessions)=>enforce(name,['read','asset','execute','model'],{models:[model],sessions}),
      scorer:{judge:ctx.judge,judgeOutput},environment:ctx.environmentCheck},project,verb,body,signal);
  });
};
