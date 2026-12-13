import {callPlugin} from '@wombat/runtime';
import path from 'node:path';
import {bindReadSession,type SessionProvider,assemblyFingerprint,mount,runRequest} from '@wombat/runtime';
import {layouts,workspaceAgents,experimentAgent} from '@wombat/agents';
import {proposerPlugin} from '@wombat/proposers';
import {executorPlugin} from '@wombat/executors';
import {deterministicPlugin,contentPlugin,blindPlugin} from '@wombat/evaluators';
import {localStorage,storagePlugin} from '@wombat/storage';
import {improvementPlanPlugin,type BaselineRequest,improvementEvidencePlugin,type ImprovementService,improvementServicePlugin} from '@wombat/improvement';
import {parallelComposePlugin} from '@wombat/strategies';
import type {EvaluationPlan} from '@wombat/protocol';
import {workspacePlugin} from '@wombat/workspace';
import {type EvaluateTask,evaluationEvidencePlugin,evaluationPlugin} from '@wombat/evaluation';
import {exact,settings} from '@wombat/runtime';
import {lessonBridge} from './lessons.js';

// In-process experiments supply an isolated agent. The public CLI never accepts an agent implementation.
interface Experiment {
  firstProposal(baseline:NonNullable<EvaluationPlan['baseline']>):Promise<Awaited<ReturnType<EvaluateTask>>>;
  evaluate(request:Parameters<EvaluateTask>[0]|BaselineRequest):ReturnType<EvaluateTask>;
  explore(request:Parameters<ImprovementService['explore']>[0]):ReturnType<ImprovementService['explore']>;
}

export function evaluationSession(agent:SessionProvider,reviewerModel:string,signal:AbortSignal):Experiment {
  const storage=localStorage();
  const assets=storagePlugin('workspace',storage);
  const trials=storagePlugin('evaluation',storage);
  const attempts=storagePlugin('improvement',storage);
  const deny=():never=>{throw new Error('Experiments cannot approve product operations.');};
  const workspaceProvider=workspacePlugin(deny,layouts);
  const execution=experimentAgent(agent,reviewerModel);
  const use=<T>(invoke:(session:Experiment)=>T|Promise<T>)=>runRequest(signal,async ctx=>{
    const workspaceId=await mount(ctx,[assets,workspaceProvider]);
    const evidenceId=await mount(ctx,[trials,attempts,evaluationEvidencePlugin,improvementEvidencePlugin],workspaceId);
    const trialProvider=evaluationPlugin(deny,
      (workspace,results)=>lessonBridge(workspace,results,ctx.improvementEvidence.lessonReflections).prepareLessons,
      {agent:true,execute:true,judge:true,grade:true,blind:true},
      {scoring:content=>assemblyFingerprint(content?[deterministicPlugin,contentPlugin,callPlugin]:[deterministicPlugin])});
    const evaluationId=await mount(ctx,[...workspaceAgents(['codex']),execution,executorPlugin,callPlugin,deterministicPlugin,contentPlugin,blindPlugin,trialProvider],evidenceId);
    const fingerprint=await mount(ctx,[improvementServicePlugin,improvementPlanPlugin,proposerPlugin(true,false),parallelComposePlugin],evaluationId);
    const {structuredCall:advise,improvements:{explore,plan:planImprovement},improvementPlan:preview,
      workspace,evaluation:{client},strategy,proposer,requestSignal:signal}=ctx;
    const evaluation=client;
    const ports={reviewerModel};
    const improvement={trial:ports,assets:workspace.service.assets,candidateForEvaluation:workspace.service.candidateForEvaluation,
      archivedRevision:workspace.service.archivedRevision,
      instructionTarget:ctx.workspaceAgent.static.instructionTarget,assemblySha256:client.assemblySha256,
      lessons:lessonBridge(workspace.service,ctx.evaluation.evidence,ctx.improvements.lessonReflections).prepareLessons,
      readAgent:ctx.readAgent,improvementSha256:fingerprint};
    const {evaluationAction,readPlan,taskInputs,referencedBaseline}=evaluation;
    const {proposeExploration}=workspace.service;
    return invoke({
      // A separate development control measures the first proposed instructions before any selection.
      async firstProposal(baseline) {
        const plan=readPlan(baseline.evaluationId);
        const request=taskInputs(plan.evaluationId);
        const original = evaluation.verifyWorkspace(plan.evaluationId,ports);
        if (plan.mode !== 'baseline' || plan.target !== 'AGENTS.md' || original !== null ||
            !referencedBaseline({...plan,baseline})) throw new Error('Expected a verified baseline without workspace instructions');
        await evaluation.verifyAgent(plan,ports,signal);
        const reader=await bindReadSession(storage.improvement.files.probe,ctx.readAgent(plan.agent),{agent:plan.agent,model:reviewerModel},signal);
        const content = await advise({...reader,model:reviewerModel,timeoutMs:plan.trialTimeoutMs,signal},[],
          'proposer',{task:request.prompt,target:plan.target,current:null},
          'Return exactly {"content":"..."} with a concise AGENTS.md for this workspace. Give reusable process and verification steps. Do not give answers, change permissions or add requirements. Maximum 4096 characters.',
          value=>exact(value,['content']) && typeof value.content==='string' && value.content.trim() &&
            value.content.length<=4096 && !value.content.includes('\0') ? value.content : undefined);
        if (!content) throw new Error('No valid proposal');
        const operationId='first-'+baseline.trialId;
        const {changeId,revision} = proposeExploration(plan.project,path.join(plan.project,plan.target),null,content,
          'Compare the first workspace instructions on the public task',{baseline,parents:[]},operationId);
        return evaluationAction({action:'evaluation_plan',operationId,changeId,revision,baseline,agent:plan.agent,model:plan.model,
          ...settings(plan),reviewerEffort:plan.reviewerEffort,reviewerSpeed:plan.reviewerSpeed,files:plan.inputs.map(input=>input.path),
          blind:plan.blind,source:request.source,taskKey:plan.taskKey,lessons:plan.lessons,
          effectiveScope:plan.effectiveScope,userFiles:request.userFiles,
          prompt:request.prompt,criteria:request.criteria,trialTimeoutMs:plan.trialTimeoutMs,
          runTimeoutMs:plan.runTimeoutMs,maxAttempts:plan.maxAttempts},ports,signal);
      },
      evaluate:async request=>preview(await (request.action==='improvement_plan'
        ? planImprovement({...request,exploration:{...request.exploration,
            improverModel:request.exploration.improverSource==='current'?undefined:request.exploration.improverModel??reviewerModel}},improvement,signal)
        : evaluationAction(request,ports,signal))),
      explore:request=>explore(request,improvement,{strategy,proposer,registerRevision:proposeExploration,evaluateTask:evaluationAction},signal),
    });
  });
  return {
    firstProposal:baseline=>use(session=>session.firstProposal(baseline)),
    evaluate:request=>use(session=>session.evaluate(request)),
    explore:request=>use(session=>session.explore(request)),
  };
}
