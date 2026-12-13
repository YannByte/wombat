import {callPlugin,selectAgent} from '@wombat/runtime';
import {rendererPlugin} from '@wombat/renderers';
import {executorPlugin} from '@wombat/executors';
import {deterministicPlugin,contentPlugin,blindPlugin} from '@wombat/evaluators';
import {sequentialPlugin,parallelComposePlugin} from '@wombat/strategies';
import {proposerPlugin} from '@wombat/proposers';
import {reflectorPlugin} from '@wombat/reflectors';
import {inspectionOperations,inspectionPlugin,inspectionReaderPlugin} from '@wombat/inspection';
import {inspectors} from '@wombat/inspectors';
import { localStorage, handoffPlugin, storagePlugin } from '@wombat/storage';
import {
  improvementServicePlugin, improvementEvidencePlugin, improvementPlanPlugin, improvementOperations, improvementPlugin,
  proposalNeeds,type ImprovementRequest,
} from '@wombat/improvement';
import { CoreError, type AgentRequest, type HarnessResult, validateAgentRequest, validateHarnessResult } from '@wombat/protocol';
import { operation, assemblyFingerprint, mount, runRequest, stepWindow, validateCatalog } from '@wombat/runtime';
import {
  type WorkspaceRequest, workspaceOperations, workspacePlugin, workspaceFactsPlugin,
} from '@wombat/workspace';
import {
  reviewer,caseDraftPlugin,rescorePlugin,evaluationLookupPlugin,evaluationEvidencePlugin, evaluationOperations, evaluationPlugin, type EvaluationRequest,trialNeeds,evaluationNeeds,type EvaluationNeeds,type EvaluationLookup,
} from '@wombat/evaluation';
import { approvalFor as authorizeFor, WaitingForApproval } from './approval.js';
import type { QueryOptions } from './query-options.js';
import { lessonBridge } from './lessons.js';
import { report } from './report.js';
import {listAgents,modelsFor,layouts,workspaceAgents,readSessionsFor,sessionsFor,providers } from '@wombat/agents';
import { agentFor } from './agent-plugin.js';

const operations = validateCatalog<Request['action']>({
  ...workspaceOperations, ...inspectionOperations, ...evaluationOperations, ...improvementOperations,
  agent_list:operation('agent.list','List Agent availability and capabilities','agent_list','AgentList','read'),
  model_list:operation('model.list','List models for one Agent','model_list','ModelList','read'),
  report_render: operation('report.render','Render a private offline report','report_render','ReportResult','read'),
});
export const publicOperations = Object.freeze(Object.values(operations));

const storage=localStorage();
const workspaceStore=storagePlugin('workspace',storage);
const inspectionStore=storagePlugin('inspection',storage);
const evaluationStore=storagePlugin('evaluation',storage);
const improvementStore=storagePlugin('improvement',storage);
const approvalFor=authorizeFor(storage.entry);
// The shared Case catalog needs all layout data. Agent implementations
// are selected separately for each operation.
const workspaceComponents=[workspaceStore,workspacePlugin(approvalFor,layouts)];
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

function evaluationComponents(request:Request,lookup:EvaluationLookup,
    reflections:Parameters<typeof lessonBridge>[2]) {
  const agent=agentFor(request,lookup);
  const surfaces=workspaceAgents(agent?[agent]:products);
  const id=(
    request.action==='evaluation_run'||request.action==='evaluation_resume'||request.action==='evaluation_rerun'?request.evaluationId:
    request.action==='exploration_run'||request.action==='exploration_resume'||request.action==='exploration_submit'?request.baseline.evaluationId:undefined);
  const plan=id?lookup.plan(id):undefined;
  const suite=request.action==='suite_resume'||request.action==='suite_run'?lookup.suitePlan(request.project,request.suiteRunId):undefined;
  const planning=request.action==='evaluation_plan'||request.action==='improvement_plan'||request.action==='suite_plan';
  const execution=plan?{task:true,skill:false,...plan.reviews??{content:plan.content,blind:plan.blind}}:suite?.needs;
  if (!execution && !planning && request.action!=='skill_evaluate')
    throw new CoreError('INVALID_ARGUMENT','Missing evaluation requirements.');
  const source=plan??suite??(planning||request.action==='skill_evaluate'?request:undefined);
  if (!agent || !source) throw new CoreError('INVALID_ARGUMENT','Missing execution binding.');
  const models='models' in source?source.models:
    source.action==='suite_plan' && source.mode==='model_upgrade'?[source.baselineModel!,source.candidateModel!]:[source.model!];
  const profile={models,effort:source.effort,speed:source.speed};
  const review=plan??suite??(planning?request:undefined);
  const prepare:Parameters<typeof evaluationPlugin>[1]=(assets,results)=>
    lessonBridge(assets,results,reflections).prepareLessons;
  const binding=sessionsFor(agent,profile);
  const selectedReview=review && reviewer({...review,agent,model:models[0]});
  const reviewId=selectedReview?.agent??agent;
  const assessment=assessmentComponents(reviewId,{
    models:[selectedReview?.model??models[0]],effort:selectedReview?.effort,speed:selectedReview?.speed,
  });

  function select(needs:EvaluationNeeds,freeze=false) {
    const reviewing=needs.grade||needs.blind||freeze;
    const extra=reviewing && reviewId!==agent?[assessment.reviewer]:[];
    // A holdout varies lesson inputs only. Freeze the same evidence readers
    // for both arms, even when one arm has no lesson references to resolve.
    const parent=assemblyFingerprint([evaluationStore,...surfaces,...extra,
      improvementStore,evaluationEvidencePlugin,improvementEvidencePlugin],workspaceId);
    const selected=[
      ...needs.agent?[binding]:[],...reviewing?[assessment.reader]:[],...needs.execute?[executorPlugin]:[],
      ...needs.grade?assessment.grade:needs.blind?[callPlugin]:[],
      ...needs.judge?[deterministicPlugin]:[],...needs.blind?[blindPlugin]:[],
      evaluationPlugin(approvalFor,prepare,needs,{scoring:assessment.scoring,plannedAssembly:freeze?plannedAssembly:undefined}),
    ];
    return {surfaces,extra,parent,selected};
  }
  function plannedAssembly(n:NonNullable<typeof execution>):string {
    const {selected,parent}=select(trialNeeds(n));
    return assemblyFingerprint(selected,parent);
  }
  return select(evaluationNeeds(execution??(planning?'plan':'skill')),planning);
}
type Request = AgentRequest['params'];
function belongs<T extends Request>(request: Request, group: Record<T['action'], unknown>): request is T {
  return Object.hasOwn(group, request.action);
}

function isLesson(request:WorkspaceRequest):request is Extract<WorkspaceRequest,{action:`lesson_${string}`}> {
  return request.action.startsWith('lesson_');
}

interface HarnessOperations {
  call(request:Request):Promise<HarnessResult>;
  lookupPlan(id:string):Promise<{project:string;runCount:number}>;
}

export function runHarness(request:Request,query:QueryOptions) {
  return withHarness(query,({call})=>call(request));
}

// One CLI command may inspect an asset, resolve a frozen agent and resume work.
// All of those operations share one Cordis request and its cancellation.
export function withHarness<T>(options:QueryOptions,invoke:(operations:HarnessOperations)=>Promise<T>) {
  return runRequest(options.signal,async ctx=>{
    async function inspectionReader() {
      if (!ctx.get('inspectionStorage')) await mount(ctx,[inspectionStore]);
      if (!ctx.get('inspectionReader')) await mount(ctx,[inspectionReaderPlugin]);
      return ctx.inspectionReader;
    }
    async function inspectionFor(scope:Extract<Request,{action:'check'}>) {
      if (!ctx.get('inspectionStorage')) await mount(ctx,[inspectionStore]);
      const selected=scope.configurationAgents??products;
      const groups=inspectors.filter(group=>!scope.rules?.length||group.rules.some(rule=>scope.rules!.includes(rule.id)));
      if (scope.rules?.some(id=>!groups.some(group=>group.rules.some(rule=>rule.id===id))))
        throw new CoreError('INVALID_ARGUMENT','Choose known inspection rules.');
      // Automatic discovery can examine several agents. Bind only those retained in the check.
      const inspection=inspectionPlugin(groups.map(group=>group.name),agents=>
        assemblyFingerprint([inspectionStore,...workspaceAgents(agents),workspaceFactsPlugin,...groups,inspection],workspaceId));
      if (!ctx.get('workspaceAgent')) await mount(ctx,workspaceAgents(selected));
      if (!ctx.get('inspection')) await mount(ctx,[workspaceFactsPlugin,...groups,inspection],assemblyFingerprint([inspectionStore],workspaceId));
      return ctx.inspection;
    }
    async function staticEvidence(request:Request,lookup:EvaluationLookup) {
      const target=request.action==='evaluation_plan'||request.action==='improvement_plan'?request:
        request.action==='evaluation_run'||request.action==='evaluation_resume'||request.action==='evaluation_rerun'
          ? lookup.plan(request.evaluationId):
        request.action==='exploration_run'||request.action==='exploration_resume'||request.action==='exploration_submit'
          ? lookup.plan(request.baseline.evaluationId):undefined;
      if (!target?.inspection) return;
      const project='project' in target ? ctx.workspace.service.facts.canonical(target.project)
        : ctx.workspace.service.candidateForEvaluation(target.changeId,target.revision).project;
      const scope=(await inspectionReader()).scope(project,target.inspection.checkId);
      if (scope.configurationAgents?.length!==1 || scope.configurationAgents[0]!==target.agent)
        throw new CoreError('CHECK_CONFLICT','Require an inspection for the selected agent only.');
      return (await inspectionFor(scope)).verify(project,target.inspection);
    }
    async function lookup() {
      if (!ctx.get('evaluationLookup')) await mount(ctx,[evaluationStore,evaluationLookupPlugin]);
      return ctx.evaluationLookup;
    }
    async function dispatch(request:Request,query:QueryOptions):Promise<HarnessResult> {
      switch (request.action) {
        case 'agent_list': {
          await mount(ctx,Object.values(providers));
          return listAgents(products.map(id=>ctx[`agent.${id}`]),storage.entry.files.probe,ctx.requestSignal);
        }
        case 'model_list': {
          await mount(ctx,[providers[request.agent]]);
          return modelsFor(ctx[`agent.${request.agent}`],storage.entry.files.probe,ctx.requestSignal);
        }
        case 'evaluation_assessment': return (await lookup()).assessment(request.reference);
        case 'evaluation_rescore': {
          const reader=await lookup();
          const plan=reader.plan(request.reference.evaluationId);
          const selection=reviewer({...plan,model:plan.models[0]});
          const assessment=assessmentComponents(selection.agent,{
            models:[selection.model],effort:selection.effort,speed:selection.speed,
          });
          await mount(ctx,[...assessment.components(plan.content),rescorePlugin(approvalFor,plan.content,assessment.scoring)],
            assemblyFingerprint([evaluationStore]));
          return ctx.rescore(request);
        }
        case 'evaluation_status': case 'evaluation_pause': case 'evaluation_stop': case 'evaluation_cancel':
          return (await lookup()).evaluationState(request);
        case 'suite_status': case 'suite_pause': case 'suite_stop': case 'suite_cancel':
          return (await lookup()).suiteState(request);
      }
      if (request.action==='check_findings') return (await inspectionReader()).findings(request);
      if (!ctx.get('workspace')) await mount(ctx,workspaceComponents);
      if (request.action==='check'||request.action==='recheck') {
        const scope=request.action==='check'?request:(await inspectionReader()).scope(request.project,request.checkId);
        const service=await inspectionFor(scope);
        const {result,suggestions}=service.inspect(request);
        if (!suggestions.length) return result;
        const links=ctx.workspace.service.registerRepairs(suggestions);
        return service.linkRepairs(result.project,result.checkId,links,request.action==='recheck' && !!request.findingId);
      }
      const repair=request.action==='change_apply'||request.action==='change_reselect'
        ? ctx.workspace.service.repairForWrite(request) : undefined;
      if (repair && !(await inspectionReader()).supportsRepair(repair.project,repair.changeId,repair))
        throw new CoreError('CHANGE_UNVERIFIED','The selected repair no longer has verifiable inspection evidence.');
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
          request.action==='reflection_review'||request.action==='reflection'||request.action==='report_render'||
          request.action==='case_save'||belongs<WorkspaceRequest>(request,workspaceOperations)&&request.action!=='case_draft') {
        await lookup();
        if (!ctx.get('evaluationEvidence')) await mount(ctx,[evaluationEvidencePlugin]);
        const {workspace:assets,evaluationEvidence:results}=ctx;
        const evidenceId=assemblyFingerprint([evaluationStore,evaluationEvidencePlugin],workspaceId);
        if (request.action==='case_save')
          return assets.service.saveVerifiedCase(request,approvalFor(operations.case_save,evidenceId),results.verifiedCaseSource(request));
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
          const id='agent' in request?request.agent:request.reflectorAgent??(await lookup()).plan(request.verification.evaluationId).agent;
          const parent=assemblyFingerprint([improvementStore,improvementEvidencePlugin],evidenceId);
          const fingerprint=request.suggestion?parent:await mount(ctx,[providers[id],readSessionsFor(id,'reflection'),callPlugin,reflectorPlugin],parent);
          return service.reflect(request,{assets:assets.service.assets,readAgent:request.suggestion?undefined:ctx.readAgent,
            authorize:approvalFor(operations.reflection,fingerprint)},bridge.attribution,
            request.suggestion?undefined:ctx.reflector,ctx.requestSignal);
        }
        if (request.action==='report_render') {
          await mount(ctx,[rendererPlugin],evidenceId);
          return report(storage.entry.files,request,assets.service,results,service,ctx.renderer);
        }
      }
      if (request.action==='case_draft') {
        if (!ctx.get('evaluationStorage')) await mount(ctx,[evaluationStore]);
        await mount(ctx,[providers[request.agent],readSessionsFor(request.agent,'draft'),callPlugin,caseDraftPlugin(approvalFor)],
          assemblyFingerprint([evaluationStore],workspaceId));
        return ctx.caseDraft(request);
      }
      const inspectionProof=await staticEvidence(request,await lookup());
      if (!ctx.get('evaluation')) {
        const reader=await lookup();
        const wantsLessons=request.action==='improvement_plan' ||
          (request.action==='evaluation_plan' && !!request.lessons?.length) ||
          ((request.action==='evaluation_run'||request.action==='evaluation_resume'||request.action==='evaluation_rerun')
            && reader.plan(request.evaluationId).lessons) ||
          ((request.action==='exploration_run'||request.action==='exploration_resume'||request.action==='exploration_submit')
            && reader.plan(request.baseline.evaluationId).lessons);
        if (wantsLessons) {
          if (!ctx.get('evaluationEvidence')) await mount(ctx,[evaluationEvidencePlugin]);
          if (!ctx.get('improvementStorage')) await mount(ctx,[improvementStore]);
          if (!ctx.get('improvementEvidence')) await mount(ctx,[improvementEvidencePlugin]);
        }
        const {surfaces,extra,selected,parent}=evaluationComponents(request,reader,
          wantsLessons?ctx.improvementEvidence.lessonReflections:undefined);
        if (!ctx.get('workspaceAgent')) await mount(ctx,surfaces);
        if (extra.length) await mount(ctx,extra);
        await mount(ctx,selected,parent);
      }
      const {workspace:assets,evaluation:trials}=ctx;
      const evaluationId=trials.fingerprint;
      if (belongs<Exclude<EvaluationRequest,{action:'evaluation_assessment'|'evaluation_rescore'}>>(request,evaluationOperations))
        return trials.invoke(request,query,inspectionProof);

      if (!ctx.get('improvementStorage')) await mount(ctx,[improvementStore]);

      if (!ctx.get('improvements')) await mount(ctx,[improvementServicePlugin],evaluationId);
      const service=ctx.improvements;
      const bridge=lessonBridge(assets.service,trials.evidence,service.lessonReflections);
      if (belongs<ImprovementRequest>(request,improvementOperations)) {
        const {parallel,isolated,choice,handoff,findings}=proposalNeeds(request.action==='improvement_plan'
          ?request:service.budget(request.baseline.evaluationId));
        if (!ctx.get('improvement')) {
          const profile=request.action==='improvement_plan'?request:(await lookup()).plan(request.baseline.evaluationId);
          const selection=isolated?selectAgent({...profile,model:'models' in profile?profile.models[0]:profile.model},choice):undefined;
          const id=selection?.agent??profile.agent;
          const evidenceId=assemblyFingerprint([improvementStore,improvementServicePlugin],workspaceId);
          if (!id) throw new CoreError('CAPABILITY_UNAVAILABLE','Missing proposal agent.');
          if (isolated && !ctx.get(`agent.${id}`)) await mount(ctx,[providers[id]]);
          const readers=selection?[readSessionsFor(id,'proposal',{
            models:[selection.model],effort:selection.effort,speed:selection.speed,
          })]:[];
          const strategy=parallel?parallelComposePlugin:sequentialPlugin;
          if (isolated && !ctx.get('structuredCall')) await mount(ctx,[callPlugin]);
          await mount(ctx,[...readers,strategy,...handoff?[handoffPlugin]:[],proposerPlugin(isolated,handoff),improvementPlugin(approvalFor,isolated,bridge.prepareLessons)],assemblyFingerprint(isolated?[callPlugin,providers[id]]:[],evidenceId));
        }
        const findingForProposal=findings?.length?(await inspectionReader()).findingForProposal:undefined;
        const inspectCandidate=inspectionProof ? (candidate:{changeId:string;revision:string})=>
          ctx.inspection.verify(inspectionProof.project,inspectionProof.binding.reference,candidate):undefined;
        return ctx.improvement.invoke(request,query,{inspectionProof,inspectCandidate,findingForProposal});
      }
      throw new CoreError('INVALID_ARGUMENT','Unsupported Harness operation.');
    }
    async function call(request:Request):Promise<HarnessResult> {
      if (!validateAgentRequest({method:'harness',params:request}) || !Object.hasOwn(operations,request.action))
        throw new CoreError('INVALID_ARGUMENT','Invalid Harness request');
      const query='stepBudgetMs' in request && request.stepBudgetMs
        ? {...options,step:stepWindow(request.stepBudgetMs)} : options;
      let response=await dispatch(request,query).catch(error=>{
        if (error instanceof WaitingForApproval) return error.result();
        throw error;
      });
      if (response.kind==='evaluation' && response.plan.contextSha256) {
        if (!ctx.get('improvementStorage')) await mount(ctx,[improvementStore]);
        if (!ctx.get('improvementPlan')) await mount(ctx,[improvementPlanPlugin]);
        response=ctx.improvementPlan(response);
      }
      if (!validateHarnessResult(response)) throw new CoreError('PROTOCOL_ERROR','Invalid Harness response');
      return response;
    }
    return invoke({call,lookupPlan:async id=>(await lookup()).plan(id)});
  });
}
