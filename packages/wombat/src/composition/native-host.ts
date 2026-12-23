import {nativeTrials} from './native-trials.js';
import {ReflectionHandoff} from '@wombat/improvement';
import {previews} from './preview.js';
import {report} from './report.js';
import {hostComparison,suiteDiff,suiteRows} from '@wombat/evaluation';
import {comparatorTask} from '@wombat/scorer-standard';
import {mount,runRequest,object,type Operation} from '@wombat/runtime';
import {type NativeHost,type Shape} from '@wombat/interface-native';
import {CoreError,validateCommand,type OperationInput} from '../contracts.js';
import {runHarness,registeredOperations,withHarness} from './harness.js';
import {diagnosisReaderPlugin,previewDiagnosis} from '@wombat/diagnosis';
import {handoffPlugin,localStorage,storagePlugin} from '@wombat/storage';
import {enforce} from './policy.js';
import {workspaceAgents} from './agents.js';
import metadata from '../../package.json' with {type:'json'};

// Specialized mappings split a single operation where the authority or executor changes.
type Route=[action:OperationInput['action'],authorization?:string];
// Current-context handoffs share business actions with independent execution.
// Select grants by route so one role cannot authorize a different execution path.
const independent=new Set([
  'evaluation run','evaluation resume','evaluation rerun','suite run','suite resume','skill evaluate',
  'exploration start','exploration resume','exploration submit','diagnosis analyze','case draft',
  'improvement suggest','reflection create',
]);
const adapters:Record<string,Route>={
  'task resolve':['task_resolve'],
  'task import':['task_resolve','history.read'],
  'diagnosis collect':['diagnose'],
  'diagnosis preview':['diagnose'],
  'diagnosis history':['diagnose','history.read'],
  'diagnosis analyze':['diagnose','diagnosis.analyze'],
  'diagnosis draft':['diagnosis_draft','history.read'],
  'improvement repair':['improvement_start','improvement.repair'],
  'improvement prepare':['improvement_start'],
  'improvement submit':['improvement_resume'],
  'improvement suggest':['improvement_start','improvement.suggest'],
  'exploration plan':['improvement_plan','exploration.plan'],
  'exploration start':['improvement_start','exploration.run'],
  'exploration resume':['improvement_resume','exploration.run'],
  'exploration submit':['exploration_submit','exploration.run'],
  'reflection prepare':['reflection'],
  'reflection submit':['reflection'],
  'reflection record':['reflection'],
  'reflection create':['reflection','reflection.create'],
};
export function nativeRoutes(catalog:readonly Operation[]){
  const routes:Record<string,Route>={...adapters};
  const mapped=new Set(Object.values(adapters).map(([action])=>String(action)));
  for(const {exposure,name,input} of catalog){
    if(exposure==='scoped'){
      if(!mapped.delete(input))throw new Error('Missing Native adapter: '+input);
      continue;
    }
    if(typeof exposure==='object')continue;
    const route=name.replace('.',' ');
    if(!/^[a-z][a-z-]* [a-z][a-z-]*$/.test(route)||Object.hasOwn(routes,route))
      throw new Error('Invalid or duplicate Native route: '+route);
    routes[route]=[input as OperationInput['action'],exposure==='confirm'?name:undefined];
  }
  if(mapped.size)throw new Error('Unowned Native adapters: '+[...mapped].join(', '));
  return routes;
}

export function bindNative(signal:AbortSignal,schemasByAction:(Shape&{properties:{action:{const:string}}})[]):NativeHost{
  const routes=nativeRoutes(registeredOperations);
  const operations:NativeHost['operations']=new Map();
  const id={type:'string',pattern:'^[a-f0-9]{64}$'},string={type:'string'};
  const reply={type:'object',additionalProperties:false,properties:{
    handoffId:id,inputSha256:id,contractSha256:id,role:string,actor:{enum:['current','subagent']},
    inheritance:{enum:['fresh','inherited','unknown']},delegation:{const:'authorized'},
    evidence:{type:'array',items:string,minItems:1,maxItems:64},gaps:{type:'array',items:string,maxItems:32},result:{}},
    required:['role','handoffId','inputSha256','contractSha256','actor','inheritance','evidence','gaps','result']};
  const invalid=():never=>{throw new CoreError('INVALID_ARGUMENT','Invalid role task.');};
  for(const submit of [false,true]){
    const verb=submit?'submit':'prepare';
    const extra=submit?{reply}:{},required=submit?['reply']:[];
    const common={project:string,diagnosisId:string,execution:id,...extra};
    operations.set('diagnosis '+verb,{authorization:'history.read',inputs:[
      {properties:{...common,role:{enum:['diagnoser','trace']}},required:['diagnosisId','execution',...required]},
      {properties:{...common,role:{const:'triage'},others:{type:'array',items:id}},
        required:['diagnosisId','execution','role','others',...required]},
      {properties:{...common,role:{const:'consolidator'},others:{type:'array',items:id},layer:string},
        required:['diagnosisId','execution','role','others','layer',...required]}],
      async call({project=process.cwd(),diagnosisId,execution,role='diagnoser',others,layer,reply}){
        if(typeof project!=='string'||typeof diagnosisId!=='string'||typeof execution!=='string'||!/^[a-f0-9]{64}$/.test(execution))return invalid();
        const stage=role==='triage'&&layer===undefined&&Array.isArray(others)&&others.every(v=>typeof v==='string')?
          {role:'triage' as const,others}:role==='consolidator'&&typeof layer==='string'&&Array.isArray(others)&&others.every(v=>typeof v==='string')?
          {role:'consolidator' as const,layer,others}:others===undefined&&layer===undefined&&(role==='trace'||role==='diagnoser')?
          {role:role as 'trace'|'diagnoser'}:invalid();
        enforce('diagnosis '+verb,['read','asset']);
        return runRequest(signal,async ctx=>{
          await mount(ctx,[storagePlugin('diagnosis',localStorage()),diagnosisReaderPlugin,handoffPlugin,...workspaceAgents(['codex'])]);
          const source=ctx.workspaceAgent.history?.('codex');
          if(!source)throw new CoreError('CAPABILITY_UNAVAILABLE','Missing task source');
          return ctx.diagnosisReader.service.attribution(project,diagnosisId,execution,'codex',source,ctx.handoffFiles,stage,reply);
        });
      }});
    operations.set('evaluation '+verb,{inputs:[{properties:{project:string,evaluationId:string,runId:string,...extra},
      required:['evaluationId','runId',...required]}],async call({project=process.cwd(),evaluationId,runId,reply}){
        if(typeof project!=='string'||typeof evaluationId!=='string'||typeof runId!=='string')return invalid();
        enforce('evaluation '+verb,['read','asset']);
        return runRequest(signal,async ctx=>{
          await mount(ctx,[storagePlugin('evaluation',localStorage()),handoffPlugin]);
          return hostComparison(ctx.evaluationStorage,ctx.handoffFiles,project,evaluationId,runId,comparatorTask,reply);
        });
      }});
  }
  // Previews only use the indicated subset of the plan schema. Never persist a plan.
  for(const action of ['suite_plan','evaluation_plan'] as const){
    const suite=action==='suite_plan';
    const schema=schemasByAction.find(s=>s.properties.action.const===action&&'changeId' in s.properties);
    if(!schema)throw new Error('Missing preview contract: '+action);
    const {action:_,...fields}=schema.properties;
    const keys=suite?['project','agent','model','trialTimeoutMs','maxSessions','timeoutMs','repetitions',
      'suiteId','caseIds','changeId','revision']:['changeId','revision','agent','model','prompt','criteria','files','requires','trialTimeoutMs','maxSessions'];
    const properties=Object.fromEntries(Object.entries(fields).filter(([k])=>keys.includes(k)));
    properties.project=string;
    const required=suite?['agent','model']:schema.required.filter(k=>k!=='action');
    operations.set(suite?'suite preview':'evaluation preview',{inputs:[{properties,required}],async call(body){
      enforce('plan.preview',['read']);
      const {project:requested=process.cwd(),...plain}=body;
      if(typeof requested!=='string')return invalid();
      const request:unknown=suite?{project:requested,...plain,mode:'regression',action}:{...plain,action};
      if(!validateCommand(request))return invalid();
      if(request.action==='evaluation_plan'&&'changeId' in request){
        const review=await runHarness({action:'change_review',project:requested,changeId:request.changeId,
          revision:request.revision},{signal});
        if(review.kind!=='change'||review.revision!==request.revision)return invalid();
        return {kind:'preview',changeId:review.changeId,revision:review.revision,target:review.path,diff:review.diff,
          criteria:request.criteria.map(c=>c.id),estimated:await previews.previewComparison(request.criteria,signal)};
      }
      if(request.action!=='suite_plan')return invalid();
      const {project,suiteId,caseIds,changeId,revision}=request;
      if(!!suiteId===!!caseIds||!!changeId!==!!revision)return invalid();
      const ids=suiteId?previews.suiteCases(project,suiteId):caseIds!;
      if(!ids.length||ids.length>64||new Set(ids).size!==ids.length)return invalid();
      const candidate=changeId?await runHarness({action:'change_review',project,changeId,revision},{signal}):undefined;
      if(candidate&&(candidate.kind!=='change'||candidate.activeRevision!==revision))return invalid();
      const cases=[];
      for(const caseId of ids){
        const record=await runHarness({action:'case_get',project,caseId},{signal});
        if(record.kind!=='case')return invalid();
        cases.push(record);
      }
      const plan=await previews.previewSuite({...request,cases,candidate},signal);
      return {kind:'preview',changeId,revision,...plan};
    }});
  }
  const sections=['tasks','diff','usage','evidence','details'];
  operations.set('report show',{inputs:[{properties:{project:string,id:string,runId:string,
    sections:{type:'array',items:{enum:sections}}},required:['id']}],
    async call({project=process.cwd(),id,runId,sections:selected}){
      if(typeof project!=='string'||typeof id!=='string'||runId!==undefined&&typeof runId!=='string'||
        selected!==undefined&&(!Array.isArray(selected)||selected.some(k=>!sections.includes(k))))return invalid();
      const root=localStorage().entry.files.projectRoot(project);
      const result=await withHarness({signal},({call})=>report({project:root,id,runId,sections:selected},call));
      return result.data;
    }});
  for(const diff of [false,true]){
    const properties={project:string,suiteRunId:string,...diff?{otherSuiteRunId:string}:{failed:{type:'boolean'}}};
    operations.set(diff?'suite diff':'suite results',{inputs:[{properties,required:diff?['suiteRunId','otherSuiteRunId']:['suiteRunId']}],
      async call({project=process.cwd(),suiteRunId,otherSuiteRunId,failed}){
        if(typeof project!=='string'||failed!==undefined&&typeof failed!=='boolean')return invalid();
        const load=async(id:unknown)=>{
          if(typeof id!=='string'||!id)return invalid();
          const result=await runHarness({action:'suite_status',project,suiteRunId:id},{signal});
          return result.kind==='suite'?result:invalid();
        };
        const left=await load(suiteRunId);
        return diff?{suiteRunId,otherSuiteRunId,diff:suiteDiff(left,await load(otherSuiteRunId))}:
          {suiteRunId,rows:suiteRows(left,!!failed)};
      }});
  }
  for(const [name,[action,authorization]] of Object.entries(routes)){
    if(operations.has(name))throw new Error('Duplicate Native route: '+name);
    const schemas=schemasByAction.filter(s=>s.properties.action.const===action);
    const history=authorization==='history.read';
    const canBindIssue=['improvement suggest','improvement prepare','improvement submit','exploration plan','exploration start',
      'exploration submit','exploration resume'].includes(name);
    const inputs:Shape[]=schemas.flatMap<Shape>(schema=>{
      const {action:_,...fields}=schema.properties;
      const required=schema.required.filter(k=>k!=='project'&&k!=='action');
      if(action==='task_resolve'&&('sourceRef' in fields)!==history)return [];
      if(name==='reflection record'){
        const {handoff,reflectorAgent,reflectorModel,reflectorEffort,reflectorSpeed,...properties}=fields;
        return [{properties,required:[...required,'suggestion',...'model' in fields?['model']:[]]}];
      }
      if(name==='reflection create'){
        const {handoff,suggestion,...properties}=fields;
        return [{properties,required:'model' in fields?[...required,'model']:required}];
      }
      if(action==='reflection'){
        const keys=['project','source','planId','baseline','verification','attemptIds','feedback','alternatives'];
        const properties=Object.fromEntries(Object.entries(fields).filter(([key])=>keys.includes(key)));
        const submit=name==='reflection submit';
        return [{properties:{...properties,...submit?{reply}:{}},required:[...required.filter(k=>k in properties),...submit?['reply']:[]]}];
      }
      if(name==='improvement repair'&&!('checkId' in fields)||name==='exploration start'&&!('baseline' in fields))return [];
      if(name==='improvement suggest'){
        if(!('proposal' in fields))return [];
        const proposal=fields.proposal as Shape;
        const {improverSource,...settings}=proposal.properties;
        return [{properties:{project:fields.project,...settings},required:[...new Set([
          ...proposal.required.filter(k=>k!=='improverSource'),'improverModel','timeoutMs','maxSessions'])]}];
      }
      if(name==='improvement prepare'){
        if(!('proposal' in fields))return [];
        const proposal=fields.proposal as Shape;
        const keys=['target','paths','goal','preserve','source','taskId','options','findings','issue','requestId'];
        return [{properties:{project:fields.project,...Object.fromEntries(Object.entries(proposal.properties)
          .filter(([k])=>keys.includes(k)))},required:proposal.required.filter(k=>keys.includes(k)&&k!=='options')}];
      }
      if(name==='improvement submit'||name==='exploration submit'||name==='exploration resume'){
        const {handoffId,result,role,...properties}=fields;
        if(name==='exploration resume')return [{properties,required}];
        if(name==='improvement submit'){delete properties.stepBudgetMs;delete properties.continueToken;}
        return [{properties:{...properties,reply},required:[...required.filter(k=>k in properties),'reply']}];
      }
      if(action!=='diagnose')return [{properties:fields,required}];
      if(name==='diagnosis preview')return [{properties:fields,required}];
      const {sourceRefs,history:window,model,maxSessions,mode,maxTurns,timeoutMs,maxTokens,taskTokens,...scope}=fields;
      const analyze=name==='diagnosis analyze';
      if(!history&&!analyze)return [{properties:scope,required}];
      const {candidate,...base}=scope;
      return ['history','sourceRefs'].map(key=>({
        properties:{...base,[key]:key==='history'?window:sourceRefs,
          ...analyze?{model,maxSessions,mode,maxTurns,timeoutMs,maxTokens,taskTokens,authorizeHistory:{const:'history.read'}}:{}},
        required:[key,...analyze?['model','authorizeHistory']:[]]
      }));
    });
    if(canBindIssue)for(const input of inputs)input.properties.authorizeHistory={const:'history.read'};
    const experiment=independent.has(name);
    const rescore=action==='evaluation_rescore';
    if(experiment||rescore)for(const input of inputs){
      if(experiment)input.required.push('authorizeAgentCli','authorizeTransfer');
      Object.assign(input.properties,{authorizeAgentCli:{const:'agent-cli'},authorizeTransfer:{const:'experiment.materials'}});
    }
    if(!inputs.length)throw new Error('Missing input contract');
    operations.set(name,{inputs,authorization,async call(body){
      const modelReview=rescore&&(body.authorizeAgentCli!==undefined||body.authorizeTransfer!==undefined);
      if((experiment||modelReview)&&(body.authorizeAgentCli!=='agent-cli'||body.authorizeTransfer!=='experiment.materials'))
        throw new CoreError('AUTHORIZATION_REQUIRED','Approve the independent run and its materials.');
      const scoped=inputs.find(s=>s.required.every(k=>Object.hasOwn(body,k))&&Object.keys(body).every(k=>Object.hasOwn(s.properties,k)));
      if(!scoped)throw new CoreError('INVALID_ARGUMENT','Unknown input');
      const {reply,authorizeHistory,authorizeAgentCli,authorizeTransfer,...plain}=body;
      if(authorizeHistory!==undefined&&authorizeHistory!=='history.read')return invalid();
      const {project=process.cwd(),...proposal}=plain;
      const disallowHistory=!history&&authorizeHistory!=='history.read';
      if(reply!==undefined&&!object(reply))return invalid();
      if(name==='diagnosis analyze'&&disallowHistory)throw new CoreError('AUTHORIZATION_REQUIRED','Reauthorize history.');
      if(name==='improvement prepare'&&proposal.options!==undefined&&(!object(proposal.options)||
          proposal.options.mode!==undefined&&proposal.options.mode!=='suggest'))return invalid();
      const hostReflection=name==='reflection prepare'||name==='reflection submit';
      const request:unknown=name==='improvement suggest'?{action,project,proposal:{...proposal,improverSource:'isolated'}}:
        name==='improvement prepare'?{action,project,proposal:{...proposal,agent:'codex',
          improverSource:'current',options:{...object(proposal.options)?proposal.options:{},mode:'suggest'}}}:
        {...Object.hasOwn(scoped.properties,'project')?{project:process.cwd()}:{},...plain,action,
        ...hostReflection?{handoff:'current',...'source' in plain?{agent:'codex'}:{}}:object(reply)?{handoffId:reply.handoffId,result:{hostReply:reply},...name==='exploration submit'?{role:reply.role}:{}}:{},
        ...action==='diagnose'?{configurationAgents:plain.configurationAgents??['codex']}:{}};
      if(!validateCommand(request))throw new CoreError('INVALID_ARGUMENT','Invalid input');
      if(name==='diagnosis preview'&&request.action==='diagnose'){
        enforce('plan.preview',['read']);
        return {kind:'preview',...previewDiagnosis(request)};
      }
      if(hostReflection){
        try{return {...await runHarness(request,{signal,reflection:{reply}})};}
        catch(error){
          if(error instanceof ReflectionHandoff)return {handoff:error.handoff};
          throw error;
        }
      }
      const query={signal,disallowHistory,localScoringOnly:!rescore||authorizeAgentCli!=='agent-cli',currentProposalAgent:name==='improvement prepare'||name==='improvement submit'?'codex' as const:undefined};
      let result=await runHarness(request,query);
      if((name==='improvement prepare'||name==='improvement suggest')&&result.kind==='improvement'&&result.status==='ready'){
        const {project,explorationId,segmentId}=result;
        if(!segmentId)throw new CoreError('CHANGE_CONFLICT','Missing proposal segment.');
        result=await runHarness({action:'improvement_resume',project,explorationId,segmentId},query);
      }
      if(result.kind==='diagnosis'){
        const names=new Map(Object.entries(routes).map(([name,[action]])=>[String(action),name]));
        return {...result,issues:result.issues.map(issue=>({...issue,next:issue.next.flatMap(key=>
          key==='improvement_start'?['improvement repair']:names.get(key)??[])}))};
      }
      if('handoff' in result&&result.handoff){
        const {handoffId}=result.handoff;
        return {...result,handoff:{...result.handoff,inputSha256:handoffId,evidence:[handoffId]}};
      }
      return {...result};
    }});
  }
  nativeTrials(operations,signal);
  const unavailable=new Map<string,string>();
  for(const [name] of operations){
    const action=routes[name]?.[0];
    const operation=registeredOperations.find(op=>op.input===action);
    const local=name==='improvement prepare'||name==='improvement submit'||name==='improvement repair'||name==='reflection prepare'||name==='reflection submit';
    try{
      if(name.startsWith('trial '))enforce(name,name==='trial next'?['read','asset','execute','model']:operations.get(name)?.authorization?['read','asset']:['read']);
      else if(!operation&&!name.endsWith(' prepare')&&!name.endsWith(' submit'))enforce(name,['read']);
      else if(local||!operation)enforce(name,['read','asset']);
      else if(name==='reflection record')enforce(name,['read']);
      else if(name==='diagnosis analyze')enforce(name,operation.effects);
      else if(name==='improvement suggest')enforce(name,['read','asset','model']);
      else enforce(name,operation.effectsFor?.({})??operation.effects);
    }catch(e){
      if(!(e instanceof CoreError)||e.code!=='POLICY_DENIED')throw e;
      unavailable.set(name,e.code);
    }
  }
  return {version:metadata.version,operations,unavailable,failure:e=>e instanceof CoreError?e.code:'INTERNAL_ERROR'};
}
