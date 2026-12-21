import {traceRecord} from './services/trace-record.js';
import {defineComponent} from 'cordis';
import type {ScopeProvider} from '@wombat/runtime';
import type {EvaluationStorage} from './storage.js';
import type {EvaluationPorts} from './services/task-plan.js';
import {createTrialRunner,interactionSha256,trialRevision} from './trial/runner.js';
import {openSkill} from './trial/skill.js';
import type {DeterministicScorer,ContentScorer,BlindScorer,ScoringPorts} from './ports/scorer.js';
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
    openSkill:NonNullable<Execution['openSkill']>;
    runTrial:import('./trial/types.js').TrialRunner;
    evaluator:import('./ports/evaluator.js').Evaluator;
    judge:DeterministicScorer['judge'];
    grade:ContentScorer['grade'];
    reviewPool:BlindScorer['reviewPool'];
    blindReview:BlindScorer['blindReview'];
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
  name:'evaluation.summary',revision:2,inject:['evaluator','evaluationStorage'],
  apply(ctx) {
    ctx.provide('summarizeSuite',recompute.bind(null,ctx.evaluationStorage,ctx.evaluator,methodSha256));
  },
});

export const trialPlugin=defineComponent({
  name:'evaluation.trial',revision:trialRevision,inject:['agentSessions','executionScope','environment'],
  apply(ctx) {
    const {agentSessions,executionScope,environment}=ctx;
    ctx.provide('runTrial',createTrialRunner(id=>agentSessions.session(id),executionScope,environment));
  },
});

export const skillProbePlugin=defineComponent({
  name:'evaluation.skill',revision:2,inject:['skillSessions','executionScope'],
  apply(ctx){ctx.provide('openSkill',openSkill(ctx.skillSessions,ctx.executionScope));},
});

function lookup(storage:EvaluationStorage) {
  return {
    assessment:readAssessment.bind(null,storage),
    traceRecord:traceRecord.bind(null,storage),
    evaluationState:evaluationState.bind(null,storage),
    suiteState:suiteState.bind(null,storage),
    plan(id:string) {
      const {plan}=readEvaluation(storage,id);
      return {project:plan.project,staticCheck:plan.staticCheck?.reference,agent:plan.agent,content:plan.criteria.some(c=>c.kind==='content'),needs:{task:true,skill:false,...plan.reviews},
        lessons:!!plan.lessons?.length,models:[plan.model],effort:plan.effort,speed:plan.speed,
        reviewerModel:plan.reviewerModel,reviewerEffort:plan.reviewerEffort,reviewerSpeed:plan.reviewerSpeed,reviewerAgent:plan.reviewerAgent};
    },
    suite(project:string,id:string) { return suiteAgent(storage,project,id).agent; },
    suitePlan(project:string,id:string) { return suiteAgent(storage,project,id); },
  };
}

export type EvaluationLookup=ReturnType<typeof lookup>;

export const evaluationLookupPlugin=defineComponent({
  name:'evaluation.lookup', revision:2, inject:['evaluationStorage'],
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
        scorer:{judge,...content?{grade:ctx.grade}:{}},probe:storage.files.probe,
        ...content?{role:ctx.reviewAgent}:{},scoring,
        authorize:scopeFor(evaluationOperations.evaluation_rescore,fingerprint),
      };
      ctx.provide('rescore',(request:Parameters<typeof rescore>[1])=>rescore(storage,request,ports,requestSignal));
    },
  });
}

type TrialRequirements={content:boolean;blind:boolean;task:boolean;skill:boolean};
export function evaluationNeeds(operation:'plan'|'skill'|TrialRequirements) {
  const freeze=operation==='plan';
  const task=typeof operation!=='string' && operation.task;
  const grade=typeof operation!=='string' && operation.content;
  const blind=typeof operation!=='string' && operation.blind;
  return {agent:true,method:operation!=='skill',task,skill:typeof operation==='string'?operation==='skill':operation.skill,
    judge:task,grade,blind,freeze,review:freeze||grade||blind,environment:freeze||task};
}
export type EvaluationNeeds=ReturnType<typeof evaluationNeeds>;

export function evaluationPlugin(scopeFor:ScopeProvider,prepareLessons:PrepareLessons,needs:EvaluationNeeds,bindings:Pick<EvaluationPorts,'scoring'|'plannedAssembly'|'lessonBinding'|'methodSha256'>) {
  const {review}=needs;
  return defineComponent({
    name:'core.evaluation', revision:27,
    inject:['workspace','workspaceAgent','evaluationStorage','requestSignal',
      ...needs.agent?['sessionChecks']:[],...review?['reviewAgent']:[],
      ...needs.environment?['environmentCheck']:[],
      ...needs.skill?['openSkill']:[],...needs.task?['runTrial']:[],...needs.method?['evaluator']:[],
      ...needs.judge?['judge']:[],
      ...needs.grade?['grade']:[],
      ...needs.blind?['blindReview','reviewPool']:[]],
    apply(ctx,{fingerprint}:{fingerprint:string}) {
      const sessions=needs.agent?ctx.sessionChecks:undefined;
      const execution:Execution={
        ...needs.environment?{environment:ctx.environmentCheck}:{},
        task:id=>sessions?.binding(id),
        ...review?{role:ctx.reviewAgent}:{},
        skill:id=>sessions?.canProbeSkill(id)??false,
        ...needs.skill?{openSkill:ctx.openSkill}:{},
        ...needs.task?{execute:ctx.runTrial}:{},
      };
      const scorer:ScoringPorts={
        ...needs.judge?{judge:ctx.judge}:{},
        ...needs.grade?{grade:ctx.grade}:{},
        ...needs.blind?{reviewPool:ctx.reviewPool,blindReview:ctx.blindReview}:{},
      };
      ctx.provide('evaluation',evaluationOperationsFor({service:ctx.workspace.service,agent:ctx.workspaceAgent.static},
        execution,needs.method?ctx.evaluator:undefined,scorer,ctx.evaluationStorage,scopeFor,prepareLessons,ctx.requestSignal,fingerprint,{...bindings,interactionSha256}));
    },
  });
}
