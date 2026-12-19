import {CoreError} from '@wombat/protocol/shared';
import {defineComponent} from 'cordis';
import type {ScopeProvider} from '@wombat/runtime';
import type {EvaluationStorage} from './storage.js';
import type {EvaluationPorts} from './services/task-plan.js';
import {createTrialRunner} from './trial/runner.js';
import {openSkill} from './trial/skill.js';
import type {Scorer} from './ports/scorer.js';
import {draftCase} from './services/case-draft.js';
import {verifiedFailures} from './services/case-source.js';
import {workspaceOperations} from '@wombat/workspace';
import {readAssessment,rescore} from './services/rescore.js';
import {evaluationOperations,evaluationOperationsFor,type Execution,type PrepareLessons} from './operations.js';
import {evaluationEvidence} from './service.js';
import {readEvaluation} from './services/records.js';
import {evaluationState} from './services/task-run.js';
import {recompute} from './services/recompute.js';
import {suiteState} from './services/suites.js';
import {suiteAgent} from './services/suite-record.js';
import {reviewInput,saveHumanReview} from './services/human-review.js';


declare module 'cordis' {
  interface Context {
    openSkill:Execution['openSkill'];
    runTrial:import('./trial/types.js').TrialRunner;
    solver:import('./ports/solver.js').Solver;
    evaluator:import('./ports/evaluator.js').Evaluator;
    judge:Scorer['judge'];
    grade:Scorer['grade'];
    reviewPool:Scorer['reviewPool'];
    blindReview:Scorer['blindReview'];
    evaluationStorage:EvaluationStorage;
    summarizeSuite(request:Parameters<typeof recompute>[3]):ReturnType<typeof recompute>;
    evaluationEvidence:ReturnType<typeof evaluationEvidence>;
    evaluationLookup:ReturnType<typeof lookup>;
    caseDraft(request:Parameters<typeof draftCase>[1]):ReturnType<typeof draftCase>;
    rescore(request:Parameters<typeof rescore>[1]):ReturnType<typeof rescore>;
    humanReview:ReturnType<typeof review>;
    evaluation:ReturnType<typeof evaluationOperationsFor>;
  }
}

export const summaryPlugin=(methodSha256:string)=>defineComponent({
  name:'evaluation.summary',revision:1,inject:['evaluator','evaluationStorage'],
  apply(ctx) {
    ctx.provide('summarizeSuite',recompute.bind(null,ctx.evaluationStorage,ctx.evaluator,methodSha256));
  },
});

export const trialPlugin=defineComponent({
  name:'evaluation.trial',revision:1,inject:['agentSessions','executionScope','environment','solver'],
  apply(ctx) {
    const {agentSessions,executionScope,environment,solver}=ctx;
    ctx.provide('runTrial',createTrialRunner(id=>agentSessions.session(id),executionScope,environment,solver));
  },
});

export const skillProbePlugin=defineComponent({
  name:'evaluation.skill',revision:1,inject:['skillSessions','executionScope'],
  apply(ctx){ctx.provide('openSkill',openSkill(ctx.skillSessions,ctx.executionScope));},
});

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
        scorer:{judge,grade:content?ctx.grade:unavailable},probe:storage.files.probe,
        role:content?ctx.reviewAgent:unavailable,scoring,
        authorize:scopeFor(evaluationOperations.evaluation_rescore,fingerprint),
      };
      ctx.provide('rescore',(request:Parameters<typeof rescore>[1])=>rescore(storage,request,ports,requestSignal));
    },
  });
}

type TrialRequirements={content:boolean;blind:boolean;task:boolean;skill:boolean};
export function trialNeeds(n:TrialRequirements):EvaluationNeeds {
  return {agent:true,method:true,task:n.task,skill:n.skill,judge:n.task,grade:n.content,blind:n.blind};
}

export function evaluationNeeds(operation:'plan'|'skill'|TrialRequirements):EvaluationNeeds {
  return typeof operation==='string'
    ?{agent:true,method:operation==='plan',task:false,skill:operation==='skill',judge:false,grade:false,blind:false}
    :trialNeeds(operation);
}

export type EvaluationNeeds={
  agent:boolean;
  task:boolean;
  skill:boolean;
  method:boolean;
  judge:boolean;
  grade:boolean;
  blind:boolean;
};

export function evaluationPlugin(scopeFor:ScopeProvider,prepareLessons:PrepareLessons,needs:EvaluationNeeds,bindings:Pick<EvaluationPorts,'scoring'|'plannedAssembly'|'lessonBinding'|'methodSha256'|'solverSha256'>) {
  const review=needs.grade || needs.blind || !!bindings.plannedAssembly;
  return defineComponent({
    name:'core.evaluation', revision:24,
    inject:['workspace','workspaceAgent','evaluationStorage','requestSignal',
      ...needs.agent?['sessionChecks']:[],...review?['reviewAgent']:[],
      ...needs.task||bindings.plannedAssembly?['environmentCheck']:[],
      ...needs.skill?['openSkill']:[],...needs.task?['runTrial']:[],...needs.method?['evaluator']:[],
      ...needs.judge?['judge']:[],
      ...needs.grade?['grade']:[],
      ...needs.blind?['blindReview','reviewPool']:[]],
    apply(ctx,{fingerprint}:{fingerprint:string}) {
      const sessions=needs.agent?ctx.sessionChecks:undefined;
      const execution:Execution={
        environment:needs.task||bindings.plannedAssembly?ctx.environmentCheck:{bind:unavailable},
        task:id=>sessions?.binding(id),
        role:review?ctx.reviewAgent:()=>undefined,
        skill:id=>sessions?.canProbeSkill(id)??false,
        openSkill:needs.skill?ctx.openSkill:unavailable,
        execute:needs.task?ctx.runTrial:unavailable,
      };
      const scorer:Scorer={
        judge:needs.judge?ctx.judge:unavailable,
        grade:needs.grade?ctx.grade:unavailable,
        reviewPool:needs.blind?ctx.reviewPool:unavailable,
        blindReview:needs.blind?ctx.blindReview:unavailable,
      };
      ctx.provide('evaluation',evaluationOperationsFor({service:ctx.workspace.service,agent:ctx.workspaceAgent.static},
        execution,needs.method?ctx.evaluator:{task:unavailable,case:unavailable,suite:unavailable,summarize:unavailable},scorer,ctx.evaluationStorage,scopeFor,prepareLessons,ctx.requestSignal,fingerprint,bindings));
    },
  });
}
