import {CoreError} from '@wombat/protocol/shared';
import {defineComponent} from 'cordis';
import type {ScopeProvider} from '@wombat/runtime';
import type {EvaluationStorage} from './storage.js';
import type {EvaluationPorts} from './services/task-plan.js';
import type {Evaluator} from './ports/evaluator.js';
import {draftCase} from './services/case-draft.js';
import {verifiedFailures} from './services/case-source.js';
import {workspaceOperations} from '@wombat/workspace';
import {readAssessment,rescore} from './services/rescore.js';
import {evaluationOperations,evaluationOperationsFor,type Execution,type PrepareLessons} from './operations.js';
import {evaluationEvidence} from './service.js';
import {readEvaluation} from './services/records.js';
import {evaluationState} from './services/task-run.js';
import {suiteState} from './services/suites.js';
import {suiteAgent} from './services/suite-record.js';
import {reviewInput,saveHumanReview} from './services/human-review.js';


declare module 'cordis' {
  interface Context {
    openSkill:Execution['openSkill'];
    executor:import('./ports/executor.js').Executor;
    judge:Evaluator['judge'];
    grade:Evaluator['grade'];
    reviewPool:Evaluator['reviewPool'];
    blindReview:Evaluator['blindReview'];
    evaluationStorage:EvaluationStorage;
    evaluationEvidence:ReturnType<typeof evaluationEvidence>;
    evaluationLookup:ReturnType<typeof lookup>;
    caseDraft(request:Parameters<typeof draftCase>[1]):ReturnType<typeof draftCase>;
    rescore(request:Parameters<typeof rescore>[1]):ReturnType<typeof rescore>;
    humanReview:ReturnType<typeof review>;
    evaluation:ReturnType<typeof evaluationOperationsFor>;
  }
}

function lookup(storage:EvaluationStorage) {
  return {
    assessment:readAssessment.bind(null,storage),
    evaluationState:evaluationState.bind(null,storage),
    suiteState:suiteState.bind(null,storage),
    plan(id:string) {
      const {plan}=readEvaluation(storage,id);
      return {project:plan.project,staticCheck:plan.staticCheck?.reference,agent:plan.agent,content:plan.criteria.some(c=>c.kind==='content'),blind:!!plan.blind,
        reviews:plan.reviews,lessons:!!plan.lessons?.length,models:[plan.model],effort:plan.effort,speed:plan.speed,
        reviewerModel:plan.reviewerModel,reviewerEffort:plan.reviewerEffort,reviewerSpeed:plan.reviewerSpeed,reviewerAgent:plan.reviewerAgent};
    },
    suite(project:string,id:string) { return suiteAgent(storage,project,id).agent; },
    suitePlan(project:string,id:string) { return suiteAgent(storage,project,id); },
  };
}

export type EvaluationLookup=ReturnType<typeof lookup>;

export const evaluationLookupPlugin=defineComponent({
  name:'evaluation.lookup', revision:1, inject:['evaluationStorage'],
  apply(ctx) { ctx.provide('evaluationLookup',lookup(ctx.evaluationStorage)); },
});

export const evaluationEvidencePlugin=defineComponent({
  name:'evaluation.evidence',revision:9,inject:['evaluationStorage'],
  apply(ctx){ctx.provide('evaluationEvidence',evaluationEvidence(ctx.evaluationStorage));},
});

function review(storage:EvaluationStorage) {
  return {reviewInput:reviewInput.bind(null,storage),saveHumanReview:saveHumanReview.bind(null,storage)};
}
export type HumanReviewService=ReturnType<typeof review>;

export const humanReviewPlugin=defineComponent({
  name:'evaluation.human', revision:2, inject:['evaluationStorage'],
  apply(ctx) { ctx.provide('humanReview',review(ctx.evaluationStorage)); },
});

function unavailable():never {
  throw new CoreError('CAPABILITY_UNAVAILABLE','This operation did not request this evaluation capability.');
}

export function caseDraftPlugin(scopeFor:ScopeProvider) {
  return defineComponent({
    name:'evaluation.case-draft',revision:3,
    inject:['evaluationStorage','workspace','requestSignal','readAgent','structuredCall'],
    apply(ctx,{fingerprint}:{fingerprint:string}) {
      const {evaluationStorage:storage,workspace,requestSignal,readAgent,structuredCall}=ctx;
      const ports={assets:workspace.service.assets,role:readAgent,advise:structuredCall,
        authorize:scopeFor(workspaceOperations.case_draft,fingerprint)};
      ctx.provide('caseDraft',(request:Parameters<typeof draftCase>[1])=>draftCase(storage.files,request,ports,requestSignal,
        request.fromEvaluationId?verifiedFailures(storage,request):undefined));
    },
  });
}

export function rescorePlugin(scopeFor:ScopeProvider,content:boolean,scoring:NonNullable<EvaluationPorts['scoring']>) {
  return defineComponent({
    name:'evaluation.rescore',revision:7,
    inject:['evaluationStorage','requestSignal','judge',...content?['reviewAgent','grade']:[]],
    apply(ctx,{fingerprint}:{fingerprint:string}) {
      const {evaluationStorage:storage,requestSignal,judge}=ctx;
      const ports={
        evaluator:{judge,grade:content?ctx.grade:unavailable},probe:storage.files.probe,
        role:content?ctx.reviewAgent:unavailable,scoring,
        authorize:scopeFor(evaluationOperations.evaluation_rescore,fingerprint),
      };
      ctx.provide('rescore',(request:Parameters<typeof rescore>[1])=>rescore(storage,request,ports,requestSignal));
    },
  });
}

type TrialRequirements={content:boolean;blind:boolean;task:boolean;skill:boolean};
export function trialNeeds(n:TrialRequirements):EvaluationNeeds {
  return {agent:true,execute:n.task||n.skill,judge:n.task,grade:n.content,blind:n.blind};
}

export function evaluationNeeds(operation:'plan'|'skill'|TrialRequirements):EvaluationNeeds {
  return typeof operation==='string'
    ?{agent:true,execute:operation==='skill',judge:false,grade:false,blind:false}
    :trialNeeds(operation);
}

export type EvaluationNeeds={
  agent:boolean;
  execute:boolean;
  judge:boolean;
  grade:boolean;
  blind:boolean;
};

export function evaluationPlugin(scopeFor:ScopeProvider,prepareLessons:PrepareLessons,needs:EvaluationNeeds,bindings:Pick<EvaluationPorts,'scoring'|'plannedAssembly'|'lessonBinding'>={}) {
  const review=needs.grade || needs.blind || !!bindings.plannedAssembly;
  return defineComponent({
    name:'core.evaluation', revision:23,
    inject:['workspace','workspaceAgent','evaluationStorage','requestSignal',
      ...needs.agent?['sessionChecks']:[],...review?['reviewAgent']:[],
      ...needs.judge||bindings.plannedAssembly?['environmentCheck']:[],
      ...needs.execute?['openSkill']:[],...needs.judge?['executor']:[],
      ...needs.judge?['judge']:[],
      ...needs.grade?['grade']:[],
      ...needs.blind?['blindReview','reviewPool']:[]],
    apply(ctx,{fingerprint}:{fingerprint:string}) {
      const sessions=needs.agent?ctx.sessionChecks:undefined;
      const execution:Execution={
        environment:needs.judge||bindings.plannedAssembly?ctx.environmentCheck:{bind:unavailable},
        task:id=>sessions?.binding(id),
        role:review?ctx.reviewAgent:()=>undefined,
        skill:id=>sessions?.canProbeSkill(id)??false,
        openSkill:needs.execute?ctx.openSkill:unavailable,
        execute:needs.judge?ctx.executor.execute.bind(ctx.executor):unavailable,
      };
      const evaluator:Evaluator={
        judge:needs.judge?ctx.judge:unavailable,
        grade:needs.grade?ctx.grade:unavailable,
        reviewPool:needs.blind?ctx.reviewPool:unavailable,
        blindReview:needs.blind?ctx.blindReview:unavailable,
      };
      ctx.provide('evaluation',evaluationOperationsFor({service:ctx.workspace.service,agent:ctx.workspaceAgent.static},
        execution,evaluator,ctx.evaluationStorage,scopeFor,prepareLessons,ctx.requestSignal,fingerprint,bindings));
    },
  });
}
