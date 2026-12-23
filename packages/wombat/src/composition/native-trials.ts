import {mount,runRequest,scopedId} from '@wombat/runtime';
import {CoreError} from '@wombat/runtime/contracts';
import {nativeTrial,nativeReport,trialSearch,trialPlugin} from '@wombat/evaluation';
import {localStorage,storagePlugin} from '@wombat/storage';
import {standardPlugin} from '@wombat/evaluator-standard';
import {judgeOutput,deterministicPlugin} from '@wombat/scorer-standard';
import {localEnvironmentPlugin} from '@wombat/environment-local';
import {supportsInstructionTrial} from '@wombat/agent-codex';
import {workspacePlugin} from '@wombat/workspace';
import type {NativeHost} from '@wombat/interface-native';
import {layouts,providers,sessionsFor} from './agents.js';
import {enforce,scopeFor} from './policy.js';


const string={type:'string'},array={type:'array',items:string};
const task={title:string,prompt:string,commands:array,output:string,requiredText:string,protectedText:array};
const fields={changeId:string,revision:string,scope:{enum:['once','reuse']},model:string,goal:string,files:array,requires:array,
  tasks:{type:'array',minItems:1,maxItems:2,items:{type:'object',properties:task,required:Object.keys(task),additionalProperties:false}}};
const plan={type:'object',properties:fields,required:Object.keys(fields),additionalProperties:false};
const grant={authorizeAgentCli:{const:'agent-cli'},authorizeTransfer:{const:'trial.materials'}};
const definitions={preview:{plan},start:{plan,preview:string,...grant},next:{id:string,ticket:string,...grant},
  cancel:{id:string},status:{id:string},find:{goal:string,target:string}};

export function nativeTrials(operations:NativeHost['operations'],signal:AbortSignal){
  for(const [verb,props] of Object.entries(definitions)){
    const name='trial '+verb;
    const write=['start','next','cancel'].includes(verb);
    operations.set(name,{authorization:write?'trial.'+verb:undefined,inputs:[{properties:{...props,project:string},
      required:verb==='find'?[]:Object.keys(props)}],async call(body){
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
        const value=typeof body.id==='string'&&scopedId.test(body.id)&&nativeReport(storage.evaluation,project,body.id);
        if(!value)throw new CoreError('EVALUATION_NOT_FOUND','Check the project and trial.');
        return value;
      }
      return runRequest(signal,async ctx=>{
        await mount(ctx,[storagePlugin('workspace',storage),workspacePlugin(scopeFor,layouts),storagePlugin('evaluation',storage),
          standardPlugin,deterministicPlugin,localEnvironmentPlugin(verb==='next'),providers.codex,
          sessionsFor('codex',{}, {task:verb==='next',skill:false}),...verb==='next'?[trialPlugin]:[]]);
        return nativeTrial(ctx.evaluationStorage,{workspace:ctx.workspace.service,supports:supportsInstructionTrial,method:ctx.evaluator,
          agent:ctx.sessionChecks.binding('codex'),execute:verb==='next'?ctx.runTrial:undefined,
          checkPolicy:(model,sessions)=>enforce(name,['read','asset','execute','model'],{models:[model],sessions}),
          scorer:{judge:ctx.judge,judgeOutput},environment:ctx.environmentCheck},project,verb,body,signal);
      });
    }});
  }
}
