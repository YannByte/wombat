import metadata from '../../package.json' with {type:'json'};
import {fingerprint,bindReadSession} from '@wombat/runtime';
import {harness2Plugin,harness2Binding,proposalBinding} from '@wombat/improver-harness2';
import {callPlugin,selectAgent} from '@wombat/runtime';
import {localEnvironmentPlugin} from '@wombat/environment-local';
import {standardPlugin} from '@wombat/evaluator-standard';
import {trialPlugin,skillProbePlugin,summaryPlugin} from '@wombat/evaluation';
import {deterministicPlugin,contentPlugin,blindPlugin} from '@wombat/scorer-standard';
import {diagnosisOperations,diagnosisPlugin,diagnosisReaderPlugin} from '@wombat/diagnosis';
import {rulesMethodPlugin} from '@wombat/improver-rules';
import { localStorage, handoffPlugin, storagePlugin } from '@wombat/storage';
import {
  staticImprovementPlugin,improvementHistoryPlugin,improvementServicePlugin, improvementEvidencePlugin, improvementPlanPlugin, improvementOperations, improvementPlugin,
  type TaskRequest,type ResumeCommand,
} from '@wombat/improvement';
import { CoreError, type OperationInput, type HarnessResult, validateCommand, validateHarnessResult } from '../contracts.js';
import { operation, assemblyFingerprint, mount, runRequest, stepWindow, validateCatalog } from '@wombat/runtime';
import {
  type WorkspaceRequest, workspacePolicy, workspaceOperations, workspacePlugin, workspaceFactsPlugin,
} from '@wombat/workspace';
import {
  reviewer,caseDraftPlugin,rescorePlugin,evaluationLookupPlugin,evaluationEvidencePlugin, evaluationOperations, evaluationPlugin, type EvaluationRequest,evaluationNeeds,type EvaluationNeeds,type EvaluationLookup,
} from '@wombat/evaluation';
import {instructionProof} from '@wombat/evaluation';
import {scopeFor,checkPolicy,enforce} from './policy.js';
import type { QueryOptions } from './query-options.js';
import { lessonBridge } from './lessons.js';
import {agentCapabilities,listAgents,modelsFor,layouts,workspaceAgents,readSessionsFor,sessionsFor,providers } from './agents.js';
import { agentFor } from './agent-plugin.js';

const operations = validateCatalog<Request['action']>({
  ...workspaceOperations, ...diagnosisOperations, ...evaluationOperations, ...improvementOperations,
  agent_list:operation('direct','agent.list','List Agent availability and capabilities','agent_list','AgentList','read'),
  model_list:operation('direct','model.list','List models for one Agent','model_list','ModelList','read'),
});
export const registeredOperations = Object.freeze(Object.values(operations));

const storage=localStorage();
const workspaceStore=storagePlugin('workspace',storage);
const diagnosisStore=storagePlugin('diagnosis',storage);
const evaluationStore=storagePlugin('evaluation',storage);
const improvementStore=storagePlugin('improvement',storage);

// The shared Case catalog needs all layout data. Agent implementations
// are selected separately for each operation.
const workspaceComponents=[workspaceStore,workspacePlugin(scopeFor,layouts)];
const workspaceId=assemblyFingerprint(workspaceComponents);
const products=Object.values(providers).map(provider=>provider.product);
type Agent=keyof typeof providers;
export function assessmentComponents(id:Agent,profile:Parameters<typeof readSessionsFor>[2]) {
  const reader=readSessionsFor(id,'review',profile);
  const reviewer=providers[id];
  const grade=[callPlugin,contentPlugin];
  const components=(content:boolean)=>content?[deterministicPlugin,reviewer,reader,...grade]:[deterministicPlugin];
  function scoring(content:boolean,agent:Agent) {
    if (content && agent!==id) throw new CoreError('CHANGE_CONFLICT','The review agent changed.');
    return assemblyFingerprint(components(content));
  }
  return {reader,reviewer,grade,components,scoring};
}

function evaluationComponents(request:DispatchRequest,lookup:EvaluationLookup,
    reflections:Parameters<typeof lessonBridge>[2]) {
  const agent=agentFor(request,lookup);
  const surfaces=workspaceAgents(agent?[agent]:products);
  const id=(
    request.action==='evaluation_run'||request.action==='evaluation_resume'||request.action==='evaluation_rerun'?request.evaluationId:
    'baseline' in request && (request.action==='improvement_start'||request.action==='improvement_resume'||request.action==='exploration_submit')?request.planId??request.baseline.evaluationId:undefined);
  const plan=id?lookup.plan(id):undefined;
  const suite=request.action==='suite_resume'||request.action==='suite_run'?lookup.suitePlan(request.project,request.suiteRunId):undefined;
  const planning=request.action==='evaluation_plan'||request.action==='improvement_plan'||request.action==='suite_plan';
  const execution=plan?.needs??suite?.needs;
  if (!execution && !planning && request.action!=='skill_evaluate')
    throw new CoreError('INVALID_ARGUMENT','Missing evaluation requirements.');
  const source=plan??suite??(planning||request.action==='skill_evaluate'?request:undefined);
  if (!agent || !source) throw new CoreError('INVALID_ARGUMENT','Missing execution binding.');
  const models='models' in source?source.models:
    source.action==='suite_plan' && source.mode==='model_upgrade'?[source.baselineModel!,source.candidateModel!]:[source.model!];
  const primary=agent;
  const profile={models,effort:source.effort,speed:source.speed};
  const review=plan??suite??(planning?request:undefined);
  const prepare:Parameters<typeof evaluationPlugin>[1]=(assets,results)=>
    lessonBridge(assets,results,reflections).prepareLessons;
  const selectedReview=review && reviewer({...review,agent,model:models[0]});
  const reviewId=selectedReview?.agent??agent;
  const assessment=assessmentComponents(reviewId,{
    models:[selectedReview?.model??models[0]],effort:selectedReview?.effort,speed:selectedReview?.speed,
  });

  function select(needs:EvaluationNeeds) {
    const {freeze,review:reviewing}=needs;
    const extra=reviewing && reviewId!==agent?[assessment.reviewer]:[];
    const parent=assemblyFingerprint([evaluationStore,...surfaces,...extra],workspaceId);
    const lessonBinding=reflections?assemblyFingerprint([improvementStore,evaluationEvidencePlugin,improvementEvidencePlugin],workspaceId):undefined;
    const selected=[
      ...needs.agent?[sessionsFor(primary,profile,needs)]:[],
      ...needs.environment?[localEnvironmentPlugin(needs.task)]:[],
      ...reviewing?[assessment.reader]:[],
      ...needs.method?[standardPlugin]:[],
      ...needs.task?[trialPlugin]:[],
      ...needs.skill?[skillProbePlugin]:[],
      ...needs.grade?assessment.grade:needs.blind?[callPlugin]:[],
      ...needs.judge?[deterministicPlugin]:[],...needs.blind?[blindPlugin]:[],
      evaluationPlugin(scopeFor,prepare,needs,{lessonBinding,
        methodSha256:assemblyFingerprint([standardPlugin]),
        scoring:assessment.scoring,plannedAssembly:freeze?plannedAssembly:undefined}),
    ];
    return {surfaces,extra,parent,selected};
  }
  function plannedAssembly(n:NonNullable<typeof execution>):string {
    const {selected,parent}=select(evaluationNeeds(n));
    return assemblyFingerprint(selected,parent);
  }
  return select(evaluationNeeds(execution??(planning?'plan':'skill')));
}
type Request = OperationInput;
type DispatchRequest=Exclude<Request,{action:'improvement_resume'}>|ResumeCommand;
function belongs<T extends Request>(request: Request, group: Record<T['action'], unknown>): request is T {
  return Object.hasOwn(group, request.action);
}

function isLesson(request:WorkspaceRequest):request is Extract<WorkspaceRequest,{action:`lesson_${string}`}> {
  return request.action.startsWith('lesson_');
}

interface HarnessOperations {
  call(request:Request):Promise<HarnessResult>;
  inspectRepair(source:{project:string;checkId:string;findingId:string}):Promise<import('@wombat/workspace').Repair|undefined>;
  lookupPlan(id:string):Promise<{project:string}>;
}

export function runHarness(request:Request,query:QueryOptions) {
  return withHarness(query,({call})=>call(request));
}

// One CLI command may inspect an asset, resolve a frozen agent and resume work.
// All of those operations share one Cordis request and its cancellation.
export function withHarness<T>(options:QueryOptions,invoke:(operations:HarnessOperations)=>Promise<T>) {
  return runRequest(options.signal,async ctx=>{
    async function diagnosisReader() {
      if (!ctx.get('diagnosisStorage')) await mount(ctx,[diagnosisStore]);
      if (!ctx.get('diagnosisReader')) await mount(ctx,[diagnosisReaderPlugin]);
      return ctx.diagnosisReader;
    }
    async function diagnosisFor(scope:Extract<Request,{action:'check'}>) {
      if (!ctx.get('diagnosisStorage')) await mount(ctx,[diagnosisStore]);
      const selected=scope.configurationAgents??products;
      const diagnosis=diagnosisPlugin(agents=>
        assemblyFingerprint([diagnosisStore,...workspaceAgents(agents),workspaceFactsPlugin,diagnosis],workspaceId));
      if (!ctx.get('workspaceAgent')) await mount(ctx,workspaceAgents(selected));
      if (!ctx.get('diagnosis')) await mount(ctx,[workspaceFactsPlugin,diagnosis],assemblyFingerprint([diagnosisStore],workspaceId));
      return ctx.diagnosis;
    }
    async function staticEvidence(request:DispatchRequest,lookup:EvaluationLookup) {
      const target=request.action==='evaluation_plan'||request.action==='improvement_plan'?request:
        request.action==='evaluation_run'||request.action==='evaluation_resume'||request.action==='evaluation_rerun'
          ? lookup.plan(request.evaluationId):
        'baseline' in request && (request.action==='improvement_start'||request.action==='improvement_resume'||request.action==='exploration_submit')
          ? lookup.plan(request.planId??request.baseline.evaluationId):undefined;
      if (!target?.staticCheck) return;
      const project='project' in target ? ctx.workspace.service.facts.canonical(target.project)
        : ctx.workspace.service.candidateForEvaluation(target.changeId,target.revision).project;
      const scope=(await diagnosisReader()).scope(project,target.staticCheck.checkId);
      if (scope.configurationAgents?.length!==1 || scope.configurationAgents[0]!==target.agent)
        throw new CoreError('CHECK_CONFLICT','Require a check for the selected agent only.');
      return (await diagnosisFor(scope)).verify(project,target.staticCheck);
    }
    async function lookup() {
      if (!ctx.get('evaluationLookup')) await mount(ctx,[evaluationStore,evaluationLookupPlugin]);
      return ctx.evaluationLookup;
    }
    function history(id:Agent) {
      const source=ctx.workspaceAgent.history?.(id);
      const required=()=>{
        if(!source)throw new CoreError('CAPABILITY_UNAVAILABLE','No history source for this agent.');
        return source;
      };
      return {supportsWindow:source?.supportsWindow??false,window:(project:string,from:number,until:number,signal:AbortSignal)=>required().window(project,from,until,signal),
        async selected(project:string,ref:string,signal:AbortSignal){
        signal.throwIfAborted();
        if(ref.startsWith('trial:'))return {records:[(await lookup()).traceRecord(project,id,ref)],excluded:{}};
        return required().selected(project,ref,signal);
      }};
    }
    async function dispatch(request:DispatchRequest,query:QueryOptions):Promise<HarnessResult> {
      switch (request.action) {
        case 'agent_list': {
          await mount(ctx,Object.values(providers));
          return listAgents(products.map(id=>agentCapabilities(ctx as unknown as Record<string,unknown>,id)),storage.entry.files.probe,ctx.requestSignal);
        }
        case 'model_list': {
          await mount(ctx,[providers[request.agent]]);
          return modelsFor(agentCapabilities(ctx as unknown as Record<string,unknown>,request.agent),storage.entry.files.probe,ctx.requestSignal);
        }
        case 'evaluation_assessment': return (await lookup()).assessment(request.reference);
        case 'evaluation_rescore': {
          const reader=await lookup();
          const plan=reader.plan(request.reference.evaluationId);
          const selection=reviewer({...plan,model:plan.models[0]});
          const assessment=assessmentComponents(selection.agent,{
            models:[selection.model],effort:selection.effort,speed:selection.speed,
          });
          await mount(ctx,[...assessment.components(plan.content),rescorePlugin(scopeFor,plan.content,assessment.scoring)],
            assemblyFingerprint([evaluationStore]));
          return ctx.rescore(request);
        }
        case 'evaluation_status': case 'evaluation_pause': case 'evaluation_stop': case 'evaluation_cancel':
          return (await lookup()).evaluationState(request);
        case 'suite_summarize':
          await mount(ctx,[evaluationStore,standardPlugin,summaryPlugin(assemblyFingerprint([standardPlugin]))]);
          return ctx.summarizeSuite(request);
        case 'suite_status': case 'suite_pause': case 'suite_stop': case 'suite_cancel':
          return (await lookup()).suiteState(request);
      }
      if(request.action==='diagnosis_issues'||request.action==='diagnosis_show')
        return (await diagnosisReader()).service.query(request);
      if(request.action==='diagnosis_draft'){
        const {service}=await diagnosisReader();
        const agent=service.load(request).run.history.agent;
        if(agent&&!ctx.get('workspaceAgent'))await mount(ctx,workspaceAgents([agent]));
        return service.draft(request,history);
      }
      if(request.action==='diagnosis_recheck'){
        const recheck=(await diagnosisReader()).service.recheck(request);
        return dispatch(recheck,query);
      }
      if (request.action==='check_findings') return (await diagnosisReader()).read(request);
      if (request.action==='improvement_status'||request.action==='improvement_stop') {
        if (!ctx.get('improvementStorage')) await mount(ctx,[improvementStore]);
        if (!ctx.get('improvementHistory')) await mount(ctx,[improvementHistoryPlugin]);
        return ctx.improvementHistory.progress(request,async read=>{
          const state=await dispatch(read,query);
          if (state.kind!=='exploration') throw new CoreError('INVALID_RECORD','Invalid exploration result.');
          return state;
        },()=>ctx.evaluationEvidence);
      }
      if (!ctx.get('workspace')) await mount(ctx,workspaceComponents);
      if(request.action==='diagnose'){
        const {service}=await diagnosisReader();
        const selected=await diagnosisFor({action:'check',project:request.project,configurationAgents:request.configurationAgents});
        return service.run(request,selected.check,history,async(agent,model,signal,cap)=>{
          const fingerprint=await mount(ctx,[callPlugin,readSessionsFor(agent,'diagnoser',{models:[model]})]);
          scopeFor(operations.diagnose,fingerprint)({operation:'diagnosis.run',effects:['model'],project:request.project,
            bindings:{models:[model],sessions:cap},details:{agent,model}});
          const bound=await bindReadSession(storage.entry.files.probe,ctx.readAgent(agent),{agent,model},signal);
          return {call:ctx.structuredCall,context:{...bound,model,signal,timeoutMs:request.timeoutMs??90000}};
        },metadata.version,async receiptId=>{
          const receipt=await dispatch({action:'change_recheck',project:request.project,receiptId},query);
          if(receipt.kind!=='change')throw new CoreError('INVALID_RECORD','Invalid application receipt.');
          return receipt;
        },query.progress,query.completedOnly);
      }
      if (request.action==='check'||request.action==='recheck') {
        const scope=request.action==='check'?request:(await diagnosisReader()).scope(request.project,request.checkId);
        const service=await diagnosisFor(scope);
        return request.action==='check'?service.check(request):service.recheck(request);
      }
      if ('proposal' in request && (request.action==='improvement_start'||request.action==='improvement_resume')) {
        const {proposal}=request;
        const {agent,improverAgent,improverModel,improverEffort,improverSpeed,findings}=proposal;
        const {method,isolated}=proposalBinding(proposal);
        const id=improverAgent??agent;
        const agents=new Set([agent]);
        const reader=findings?.length?await diagnosisReader():undefined;
        if (reader) for (const {checkId} of findings??[])
          for (const a of reader.scope(request.project,checkId).configurationAgents??products) agents.add(a);
        await mount(ctx,workspaceAgents([...agents]));
        const issue=proposal.issue?await (await diagnosisReader()).service.evidence(request.project,agent,
          proposal.issue,history):undefined;
        if (isolated&&!agents.has(id)) await mount(ctx,[providers[id]]);
        if (!ctx.get('improvementStorage')) await mount(ctx,[improvementStore]);
        if (!ctx.get('improvementHistory')) await mount(ctx,[improvementHistoryPlugin]);
        const selected=isolated?[callPlugin,readSessionsFor(id,'proposal',{models:[improverModel!],effort:improverEffort,speed:improverSpeed})]:[handoffPlugin];
        const binding=assemblyFingerprint([improvementStore,method,...selected,...workspaceAgents([...new Set([...agents,id])])],workspaceId);
        await mount(ctx,[method,...selected]);
        return ctx.improvementHistory.propose(request,ctx.workspace.service,ctx.workspaceAgent.static,ctx.improver,binding,
          scopeFor(improvementOperations[request.action],binding,request.action==='improvement_resume'?{continues:[improvementOperations.improvement_start]}:undefined),
          ctx.requestSignal,isolated?{call:ctx.structuredCall}:{handoff:ctx.handoffFiles},isolated?ctx.readAgent:undefined,reader?.findingForProposal,issue);
      }
      if ((request.action==='improvement_start'||request.action==='improvement_resume') && 'checkId' in request) {
        const scope=(await diagnosisReader()).scope(request.project,request.checkId);
        const selected=await diagnosisFor(scope);
        if (!ctx.get('improvementStorage')) await mount(ctx,[improvementStore]);
        if (!ctx.get('staticImprovement')) await mount(ctx,[rulesMethodPlugin,staticImprovementPlugin(selected,scopeFor)],assemblyFingerprint([improvementStore],selected.binding(scope)));
        return ctx.staticImprovement(request,query.step);
      }
      const repair=request.action==='change_apply'||request.action==='change_reselect'
        ? ctx.workspace.service.repairForWrite(request) : undefined;
      if (repair) {
        if (!ctx.get('improvementStorage')) await mount(ctx,[improvementStore]);
        if (!ctx.get('improvementHistory')) await mount(ctx,[improvementHistoryPlugin]);
        const proof=ctx.improvementHistory.repairEvidence(repair);
        const scope=(await diagnosisReader()).scope(repair.project,repair.checkId);
        const rules=await diagnosisFor(scope);
        if (!proof || !rules.supportsRepair(proof))
          throw new CoreError('CHANGE_UNVERIFIED','The selected repair no longer has verified check evidence.');
      }
      if(request.action==='change_apply'){
        const proof=instructionProof(storage.evaluation,storage.entry.files.projectRoot(request.project),
          request.changeId,request.revision,request.activationVersion);
        if(proof){
          if(request.verification&&fingerprint(request.verification)!==fingerprint(proof.reference))
            throw new CoreError('CHANGE_CONFLICT','Use the reviewed revision without conflicting evidence.');
          const apply={...request,verification:proof.reference};
          const requirement=ctx.workspace.service.evidenceForWrite(apply);
          if(requirement){
            if(requirement.baseline)throw new CoreError('CHANGE_UNVERIFIED','Recheck the original exploration and lessons.');
            proof.checkInputs(ctx.workspace.service);
          }
          return ctx.workspace.invoke(apply,{repair,...requirement?{proof:{...requirement,verified:proof.verified}}:{}});
        }
      }
      if (belongs<WorkspaceRequest>(request,workspaceOperations) && !isLesson(request) &&
          request.action!=='case_draft' &&
          !(request.action==='case_save' && (request.fromEvaluationId || request.fromSkillEvaluationId)) &&
          !((request.action==='change_apply'||request.action==='change_reselect') && request.verification)) {
        if (request.action==='task_resolve' && 'sourceRef' in request) {
          await mount(ctx,workspaceAgents([request.agent]));
          return ctx.workspace.invoke(request,{source:ctx.workspaceAgent.source?.(request.agent)});
        }
        return ctx.workspace.invoke(request,{repair});
      }

      if (request.action==='exploration_status'||request.action==='exploration_pause'||request.action==='exploration_cancel'||request.action==='exploration_stop'||
          request.action==='reflection_review'||request.action==='reflection'||
          request.action==='case_save'||belongs<WorkspaceRequest>(request,workspaceOperations)&&request.action!=='case_draft') {
        await lookup();
        if (!ctx.get('evaluationEvidence')) await mount(ctx,[evaluationEvidencePlugin]);
        const {workspace:assets,evaluationEvidence:results}=ctx;
        const evidenceId=assemblyFingerprint([evaluationStore,evaluationEvidencePlugin],workspaceId);
        if (request.action==='case_save')
          return assets.service.saveVerifiedCase(request,scopeFor(operations.case_save,evidenceId),results.verifiedCaseSource(request));
        if (!ctx.get('improvementStorage')) await mount(ctx,[improvementStore]);
        if (!ctx.get('improvementEvidence')) await mount(ctx,[improvementEvidencePlugin]);
        const service=ctx.improvementEvidence;
        const bridge=lessonBridge(assets.service,results,service.lessonReflections);
        if (request.action==='change_apply'||request.action==='change_reselect') {
          const requirement=assets.service.evidenceForWrite(request);
          if (!requirement) return assets.invoke(request);
          const plan=service.requireQualifiedChange(requirement.reference,requirement);
          bridge.recheckLessons(plan);
          return assets.invoke(request,{repair,proof:{...requirement,verified:plan}});
        }
        if (belongs<WorkspaceRequest>(request,workspaceOperations) && isLesson(request))
          return assets.invoke(request,{lessons:bridge.verifyLessons(request)});
        if (request.action==='exploration_status'||request.action==='exploration_pause'||request.action==='exploration_cancel'||request.action==='exploration_stop')
          return service.state(request);
        if (request.action==='reflection_review') return service.reviewReflection(request.reflectionId);
        if (request.action==='reflection') {
          const id='agent' in request?request.agent:request.reflectorAgent??(await lookup()).plan(('baseline' in request?request.baseline:request.verification).evaluationId).agent;
          const parent=assemblyFingerprint([improvementStore,improvementEvidencePlugin],evidenceId);
          const baseline='baseline' in request?request.baseline:request.suggestion || !('verification' in request)?undefined:
            service.reflectionBaseline(assets.service.archivedRevision,request.verification)?.baseline;
          if(!!options.reflection!==!!request.handoff)throw new CoreError('INVALID_ARGUMENT','Missing reflection port.');
          const fingerprint=request.suggestion?parent:await mount(ctx,[...request.handoff?[handoffPlugin]:[providers[id],readSessionsFor(id,'reflection'),callPlugin],
            baseline?harness2Binding(service.binding('planId' in request && request.planId?request.planId:baseline.evaluationId)).method:harness2Plugin(false)],parent);
          return service.reflect(request,{host:options.reflection?{files:ctx.handoffFiles,...options.reflection}:undefined,assets:assets.service.assets,archivedRevision:assets.service.archivedRevision,readAgent:request.suggestion||request.handoff?undefined:ctx.readAgent,
            authorize:scopeFor(operations.reflection,fingerprint),call:request.suggestion||request.handoff?undefined:ctx.structuredCall},bridge.attribution,
            request.suggestion?undefined:ctx.improver,ctx.requestSignal);
        }
      }
      if (request.action==='case_draft') {
        if (!ctx.get('evaluationStorage')) await mount(ctx,[evaluationStore]);
        await mount(ctx,[providers[request.agent],readSessionsFor(request.agent,'draft'),callPlugin,caseDraftPlugin(scopeFor)],
          assemblyFingerprint([evaluationStore],workspaceId));
        return ctx.caseDraft(request);
      }
      // Mount the surfaces for every selected finding before binding the task Agent.
      // A multi-Agent Check retains its original scope on candidate rechecks.
      const lookupReader=await lookup();
      const task=belongs<TaskRequest>(request,improvementOperations)?request:undefined;
      let binding:ReturnType<typeof harness2Binding>|undefined;
      let issueEvidence;
      let findingReader:Awaited<ReturnType<typeof diagnosisReader>>|undefined;
      if (task) {
        if (task.action==='improvement_plan') binding=harness2Binding(task);
        else {
          if (!ctx.get('evaluationEvidence')) await mount(ctx,[evaluationEvidencePlugin]);
          if (!ctx.get('improvementStorage')) await mount(ctx,[improvementStore]);
          if (!ctx.get('improvementEvidence')) await mount(ctx,[improvementEvidencePlugin]);
          binding=harness2Binding(ctx.improvementEvidence.binding(task.planId??task.baseline.evaluationId));
        }
        if(binding.issue){
          if(binding.findings||task.action==='improvement_plan'&&('mode' in task||!task.paths?.length||!task.model))
            throw new CoreError('INVALID_ARGUMENT','Select a Case and explicit edit scope.');
          const profile=task.action==='improvement_plan'?task:lookupReader.plan(task.planId??task.baseline.evaluationId);
          if(!ctx.get('workspaceAgent'))await mount(ctx,workspaceAgents([profile.agent]));
          issueEvidence=await (await diagnosisReader()).service.evidence(profile.project,profile.agent,
            binding.issue,history);
        }
        if (binding.findings?.length) {
          const profile=task.action==='improvement_plan'?task:lookupReader.plan(task.planId??task.baseline.evaluationId);
          const reader=await diagnosisReader();
          const agents=new Set([profile.agent]);
          for (const {checkId} of binding.findings) {
            const scope=reader.scope(profile.project,checkId);
            for (const agent of scope.configurationAgents??products) agents.add(agent);
          }
          if (!ctx.get('workspaceAgent')) await mount(ctx,workspaceAgents([...agents]));
          await diagnosisFor(reader.scope(profile.project,binding.findings[0].checkId));
          findingReader=reader;
        }
      }
      const checkProof=await staticEvidence(request,lookupReader);
      if (!ctx.get('evaluation')) {
        const reader=await lookup();
        const wantsLessons=request.action==='improvement_plan' ||
          (request.action==='evaluation_plan' && !!request.lessons?.length) ||
          ((request.action==='evaluation_run'||request.action==='evaluation_resume'||request.action==='evaluation_rerun')
            && reader.plan(request.evaluationId).lessons) ||
          (('baseline' in request && (request.action==='improvement_start'||request.action==='improvement_resume'||request.action==='exploration_submit'))
            && reader.plan(request.planId??request.baseline.evaluationId).lessons);
        if (wantsLessons) {
          if (!ctx.get('evaluationEvidence')) await mount(ctx,[evaluationEvidencePlugin]);
          if (!ctx.get('improvementStorage')) await mount(ctx,[improvementStore]);
          if (!ctx.get('improvementEvidence')) await mount(ctx,[improvementEvidencePlugin]);
        }
        const {surfaces,extra,selected,parent}=evaluationComponents(request,reader,
          wantsLessons?ctx.improvementEvidence.lessonReflections:undefined);
        if (!ctx.get('workspaceAgent')) await mount(ctx,surfaces);
        if (extra.length && !ctx.get(extra[0].name)) await mount(ctx,extra);
        await mount(ctx,selected,parent);
      }
      const {workspace:assets,evaluation:trials}=ctx;
      const evaluationId=trials.fingerprint;
      if (belongs<Exclude<EvaluationRequest,{action:'evaluation_assessment'|'evaluation_rescore'}>>(request,evaluationOperations))
        return trials.invoke(request,query,checkProof);

      if (!ctx.get('improvementStorage')) await mount(ctx,[improvementStore]);

      if (!ctx.get('improvements')) await mount(ctx,[improvementServicePlugin],evaluationId);
      const service=ctx.improvements;
      const bridge=lessonBridge(assets.service,trials.evidence,service.lessonReflections);
      if (task && binding) {
        const {isolated,choice,handoff,method}=binding;
        if (!ctx.get('improvement')) {
          const profile=task.action==='improvement_plan'?task:lookupReader.plan(task.planId??task.baseline.evaluationId);
          const selection=isolated?selectAgent({...profile,model:'models' in profile?profile.models[0]:profile.model},choice):undefined;
          const id=selection?.agent??profile.agent;
          const evidenceId=assemblyFingerprint([improvementStore,improvementServicePlugin],workspaceId);
          if (!id) throw new CoreError('CAPABILITY_UNAVAILABLE','Missing proposal agent.');
          if (isolated && !ctx.get(`agent.${id}`)) await mount(ctx,[providers[id]]);
          const readers=selection?[readSessionsFor(id,'proposal',{
            models:[selection.model],effort:selection.effort,speed:selection.speed,
          })]:[];
          if (isolated && !ctx.get('structuredCall')) await mount(ctx,[callPlugin]);
          await mount(ctx,[...readers,...handoff?[handoffPlugin]:[],method,improvementPlugin(scopeFor,isolated,handoff,bridge.prepareLessons)],assemblyFingerprint(isolated?[callPlugin,providers[id]]:[],evidenceId));
        }
        const findingForProposal=findingReader?.findingForProposal;
        const recheckFinding=findingReader && ctx.diagnosis.recheckFinding;
        const inspectCandidate=checkProof ? (candidate:{changeId:string;revision:string})=>
          ctx.diagnosis.verify(checkProof.project,checkProof.binding.reference,candidate):undefined;
        return ctx.improvement.invoke(task,query,{issueEvidence,checkProof,inspectCandidate,findingForProposal,recheckFinding});
      }
      throw new CoreError('INVALID_ARGUMENT','Unsupported Harness operation.');
    }
    async function call(request:Request):Promise<HarnessResult> {
      if (!validateCommand(request) || !Object.hasOwn(operations,request.action))
        throw new CoreError('INVALID_ARGUMENT','Invalid Harness request');
      const query='stepBudgetMs' in request && request.stepBudgetMs
        ? {...options,step:stepWindow(request.stepBudgetMs)} : options;
      if (request.action==='improvement_resume') {
        checkPolicy(operations.improvement_status,request);
        if (!ctx.get('improvementStorage')) await mount(ctx,[improvementStore]);
        if (!ctx.get('improvementHistory')) await mount(ctx,[improvementHistoryPlugin]);
      }
      const resolved=request.action==='improvement_resume'?ctx.improvementHistory.resolve(request):request;
      // Check persisted ownership before resolving evidence or mounting execution providers.
      if (request.action==='improvement_resume' && options.currentProposalAgent &&
          (!('proposal' in resolved) || resolved.proposal.improverSource!=='current' ||
           resolved.proposal.agent!==options.currentProposalAgent))
        throw new CoreError('CHANGE_CONFLICT','Expected a current-session proposal.');
      checkPolicy(belongs<WorkspaceRequest>(resolved,workspaceOperations)?workspacePolicy(resolved):operations[resolved.action],resolved);
      let response=await dispatch(resolved,query);
      if (response.kind==='evaluation' && response.plan.contextSha256) {
        if (!ctx.get('improvementStorage')) await mount(ctx,[improvementStore]);
        if (!ctx.get('improvementPlan')) await mount(ctx,[improvementPlanPlugin]);
        response=ctx.improvementPlan(response);
      }
      if (!validateHarnessResult(response)) throw new CoreError('PROTOCOL_ERROR','Invalid Harness response');
      return response;
    }
    return invoke({call,async inspectRepair(source){
      enforce('plan.preview',['read']);
      if(!ctx.get('workspace'))await mount(ctx,workspaceComponents);
      const scope=(await diagnosisReader()).scope(source.project,source.checkId);
      return (await diagnosisFor(scope)).inspect(source);
    },lookupPlan:async id=>{enforce(operations.evaluation_status.name,['read']);return {project:(await lookup()).plan(id).project};}});
  });
}
