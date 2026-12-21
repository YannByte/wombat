import {proposalExploration} from './services/proposal.js';
import {readProgress,resolveResume} from './services/lifecycle.js';
import {staticExploration,repairEvidence,type StaticRequest,type StaticChecks} from './services/static-exploration.js';
import {defineComponent} from 'cordis';
import type {ScopeProvider} from '@wombat/runtime';
import type {ImprovementStorage} from './storage.js';
import {type EvaluationResult} from '@wombat/protocol/contracts';
import type {Improver} from './improver.js';
import {describeEvaluation} from './services/improvement-plan.js';
import {createImprovementService,improvementEvidence,type ImprovementService} from './service.js';
import {improvementOperations,improvementOperationsFor} from './operations.js';

declare module 'cordis' {
  interface Context {
    handoffFiles:import('./services/advice.js').HandoffFiles;
    improvementStorage:ImprovementStorage;
    improver:Improver;
    staticImprovement(request:StaticRequest,step?:import('@wombat/runtime').StepWindow):ReturnType<typeof staticExploration>;
    improvementHistory:ReturnType<typeof history>;
    improvements:ImprovementService;
    improvementEvidence:ReturnType<typeof improvementEvidence>;
    improvementPlan(result:EvaluationResult):EvaluationResult;
    improvement:ReturnType<typeof improvementOperationsFor>;
  }
}

export const improvementEvidencePlugin=defineComponent({
  name:'improvement.evidence',revision:11,inject:['evaluationEvidence','improvementStorage'],
  apply(ctx){ctx.provide('improvementEvidence',improvementEvidence(ctx.improvementStorage,ctx.evaluationEvidence));},
});

export const improvementServicePlugin=defineComponent({
  name:'improvement.service', revision:10, inject:['evaluation','improvementStorage'],
  apply(ctx) {
    ctx.provide('improvements',createImprovementService(ctx.improvementStorage,ctx.evaluation.client));
  },
});

export const improvementPlanPlugin=defineComponent({
  name:'improvement.plan', revision:3, inject:['improvementStorage'],
  apply(ctx) {
    ctx.provide('improvementPlan',(value:EvaluationResult)=>describeEvaluation(ctx.improvementStorage,value));
  },
});

export function improvementPlugin(scopeFor:ScopeProvider,isolated:boolean,handoff:boolean,lessons:import('@wombat/workspace').LessonResolver) {
  return defineComponent({
    name:'core.improvement', revision:38,
    inject:['workspace','workspaceAgent','evaluation','improvements','improver','requestSignal',...isolated?['readAgent','structuredCall']:[],...handoff?['handoffFiles']:[]],
    apply(ctx,{fingerprint}:{fingerprint:string}) {
      const {improver}=ctx;
      ctx.provide('improvement',improvementOperationsFor(ctx.workspace.service,ctx.workspaceAgent.static,lessons,ctx.evaluation.client,
        improver,ctx.improvements,scopeFor,ctx.requestSignal,fingerprint,isolated?ctx.readAgent:undefined,
        {call:isolated?ctx.structuredCall:undefined,handoff:handoff?ctx.handoffFiles:undefined}));
    },
  });
}

function history(storage:ImprovementStorage) {
  return {
    propose:proposalExploration.bind(null,storage) as import('./services/proposal.js').ProposalHandler,
    resolve:resolveResume.bind(null,storage),
    progress:readProgress.bind(null,storage),
    repairEvidence:repairEvidence.bind(null,storage),
  };
}

export const improvementHistoryPlugin=defineComponent({
  name:'improvement.history',revision:3,inject:['improvementStorage'],
  apply(ctx){ctx.provide('improvementHistory',history(ctx.improvementStorage));},
});

export function staticImprovementPlugin(checks:StaticChecks,scopeFor:ScopeProvider) {
  return defineComponent({
    name:'improvement.static',revision:3,inject:['improvementStorage','workspace','improver','requestSignal'],
    apply(ctx,{fingerprint}:{fingerprint:string}) {
      const {improvementStorage,workspace,improver,requestSignal}=ctx;
      ctx.provide('staticImprovement',(request:StaticRequest,step?:import('@wombat/runtime').StepWindow)=>staticExploration(improvementStorage,improver,checks,
        workspace.service.registerRepair,request,requestSignal,fingerprint,
        scopeFor(improvementOperations[request.action],fingerprint,{continues:request.action==='improvement_resume'
          ?[improvementOperations.improvement_start]:undefined}),step));
    },
  });
}
