import {defineComponent} from 'cordis';
import type {ApprovalProvider} from '@wombat/runtime';
import type {ImprovementStorage} from './storage.js';
import type {EvaluationResult} from '@wombat/protocol/contracts';
import type {Strategy} from './strategy.js';
import type {Proposer} from './services/advice.js';
import {describeEvaluation} from './services/improvement-plan.js';
import {createImprovementService,improvementEvidence,type ImprovementService} from './service.js';
import {improvementOperationsFor} from './operations.js';

declare module 'cordis' {
  interface Context {
    improvementStorage:ImprovementStorage;
    improvements:ImprovementService;
    improvementEvidence:ReturnType<typeof improvementEvidence>;
    improvementPlan(result:EvaluationResult):EvaluationResult;
    strategy:Strategy;
    proposer:Proposer;
    improvement:ReturnType<typeof improvementOperationsFor>;
  }
}

export const improvementEvidencePlugin=defineComponent({
  name:'improvement.evidence',revision:4,inject:['workspace','evaluationEvidence','improvementStorage'],
  apply(ctx){ctx.provide('improvementEvidence',improvementEvidence(ctx.improvementStorage,ctx.evaluationEvidence,ctx.workspace.service.assets));},
});

export const improvementServicePlugin=defineComponent({
  name:'improvement.service', revision:4, inject:['workspace','evaluation','improvementStorage'],
  apply(ctx) {
    ctx.provide('improvements',createImprovementService(ctx.improvementStorage,ctx.evaluation.client,ctx.workspace.service.assets));
  },
});

export const improvementPlanPlugin=defineComponent({
  name:'improvement.plan', revision:1, inject:['improvementStorage'],
  apply(ctx) {
    ctx.provide('improvementPlan',(value:EvaluationResult)=>describeEvaluation(ctx.improvementStorage,value));
  },
});

export function improvementPlugin(approvalFor:ApprovalProvider,isolated:boolean,lessons:import('@wombat/workspace').LessonResolver) {
  return defineComponent({
    name:'core.improvement', revision:14,
    inject:['workspace','workspaceAgent','evaluation','improvements','strategy','proposer','requestSignal',...isolated?['readAgent']:[]],
    apply(ctx,{fingerprint}:{fingerprint:string}) {
      ctx.provide('improvement',improvementOperationsFor(ctx.workspace.service,ctx.workspaceAgent.static.instructionTarget,lessons,ctx.evaluation.client,
        ctx.strategy,ctx.proposer,ctx.improvements,approvalFor,ctx.requestSignal,fingerprint,isolated?ctx.readAgent:undefined));
    },
  });
}
