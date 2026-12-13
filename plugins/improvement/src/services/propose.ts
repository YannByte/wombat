import type {ImprovementContext} from './plan-exploration.js';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {CoreError, type ExplorationResult, type ExplorationRound} from '@wombat/protocol/contracts';
import {sameAssessment} from '@wombat/evaluation';
import {exact,note,type CallContext} from '@wombat/runtime';
import type {WorkspaceService} from '@wombat/workspace';
import type {EvaluationReader} from '../service.js';
import type {Strategy} from '../strategy.js';
import {reviewMinimum} from '../batch.js';
import {eligibility} from '../selection.js';
import type {Proposer} from './advice.js';
import type {RevisionIntent} from './exploration-record.js';
import {archivedContent,parentOf,type Choice,type RoundContext,type Tested} from './round.js';

type Suggestion = RevisionIntent['suggestion'];
const fields = ['content','hypothesis','scope','counterexample','evidence'];

function proposal(value: unknown, evidenceIds: string[], exclude: (string | null)[]): Suggestion | undefined {
  if (!exact(value, fields)) return;
  const { content, hypothesis, scope, counterexample, evidence } = value;
  if (typeof content !== 'string' || !content.trim() || content.includes('\0') || exclude.includes(content) ||
      !note(hypothesis) || !note(scope) || !note(counterexample) || !note(evidence) || !evidenceIds.includes(evidence)) return;
  return { content, hypothesis, scope, counterexample, evidence };
}

// A rejected trial is evidence for its own direction only. It never becomes
// the starting revision, the comparison baseline, or a source of lessons.
function rejection(evaluation: EvaluationReader, choice: Choice, baseline: ExplorationResult['baseline'], ports: ImprovementContext, bundle?: boolean) {
  const { plan, trial, run } = evaluation.trialEvidence(choice.verification!);
  if (plan.changeId !== choice.changeId || plan.revision !== choice.revision ||
      !sameAssessment(plan.baseline, baseline) || plan.evaluationId !== choice.evaluationId ||
      eligibility(run) !== choice.reason) throw new CoreError('CHANGE_CONFLICT', 'Rejection evidence changed.');
  const evidence = evaluation.reviewEvidence(trial, 'rejected', bundle);
  const checks = run.comparisons.map(({criterionId, outcome}) => {
    const row = trial.criteria.find(item => item.criterionId === criterionId)!;
    return { id: criterionId, outcome, reason: row.reason, path: row.artifactPath,
      quote: row.quote, items: row.itemIds, gap: row.gap };
  });
  const candidate=archivedContent(ports.archivedRevision,plan,choice);
  return { files: evidence.files, feedback: { content: candidate, hypothesis: choice.hypothesis,
    reason: choice.reason, checks, trace: evidence.trace } };
}

export const actionable = (choice: Choice) => choice.direction !== 'combined' && choice.verification &&
  (choice.reason === 'regressed' || choice.reason === 'criterion_failed');

interface ProposalContext extends RoundContext {
  findings:ReturnType<typeof import('./plan-exploration.js').proposalFindings>;
  context?:CallContext;
  original:string|null;
  parent?:Choice;
  registration:{pending?:RevisionIntent};
  strategy:Strategy;
  propose:ReturnType<Proposer>;
  registerRevision:WorkspaceService['proposeExploration'];
  branchCost:number;
  proposerCost:number;
  protect(sessions:number):void;
}

export function prepareProposals(input:ProposalContext) {
  const {evaluation,plan,task,ports,report,signal,original,parent,registration,checkpoint,
    context,strategy,propose,registerRevision,branchCost,proposerCost,protect,progress}=input;
  const bundle=context?.session.bundleReview;
  const {baseline,budget:{goal,preserve,directions,maxRounds,maxSessions}}=report;
  const originalTrial=evaluation.referencedBaseline({...plan,baseline})!;
  const inherited=parent && evaluation.trialEvidence(parent.verification!);
  if (inherited && (inherited.changeId!==parent?.changeId || inherited.revision!==parent.revision ||
      !sameAssessment(inherited.plan.baseline,baseline)))
    throw new CoreError('CHANGE_CONFLICT','The starting revision and its assessment disagree.');
  const base=inherited?.trial??originalTrial;
  const start = parent ? ports.candidateForEvaluation(parent.changeId, parent.revision).candidate : original;
  const observations = base.criteria.filter(item => item.status === 'fail' &&
    plan.criteria.some(rule => rule.id === item.criterionId && rule.purpose === 'improve'));
  const unknown = base.criteria.filter(item => item.status === 'unconfirmed' &&
    plan.criteria.some(rule => rule.id === item.criterionId && rule.purpose === 'improve'));
  const { advice } = ports.lessons(plan, true);
  const startEvidence=evaluation.reviewEvidence(base,'trial',bundle);
  const originalEvidence=inherited && evaluation.reviewEvidence(originalTrial,'baseline',bundle);
  const files={...originalEvidence?.files,...startEvidence.files};
  // A proposal needs the verified constraints too. These cannot initiate a
  // proposal or serve as its evidence ID.
  const constraints=base.criteria.filter(row=>plan.criteria.some(rule=>rule.id===row.criterionId &&
    rule.purpose==='preserve') && row.status!=='unconfirmed').map(({criterionId,status,reason,quote,artifactPath,itemIds,gap})=>
    ({criterionId,status,reason,quote,path:artifactPath,items:itemIds,gap}));
  const common = { goal, preserve, targetAgent:plan.agent, target: plan.target, current: start, task:task.prompt,trace:startEvidence.trace,
    startFrom:parent?.verification??baseline,
    ...(originalEvidence ? {baseline:{reference:baseline,trace:originalEvidence.trace},
      comparisons:inherited?.run.comparisons,quality:inherited?.run.blind} : {}),
    acceptance:plan.criteria.map(rule=>rule.kind==='content' ?
      {id:rule.id,purpose:rule.purpose,rubric:rule.rubric,path:rule.path} :
      {id:rule.id,purpose:rule.purpose,kind:rule.kind}),
    ...(constraints.length ? {constraints} : {}),
    ...(advice.length ? { lessons: advice } : {}) };

  function registerFor(round:ExplorationRound) {
    const publish = ({method,direction,suggestion,parents,proposalId,references}:RevisionIntent) => {
      evaluation.verifyWorkspace(plan.evaluationId, ports.trial);
      const { content, ...reasoning } = suggestion;
      const proposal = { before: start, after: content };
      const { uses } = ports.lessons({ ...plan, criteria: task.criteria }, true, proposal);
      const change = registerRevision(plan.project, path.join(plan.project, plan.target), original, content, goal,
        { baseline, parents, ...(uses.length ? { lessonUses: uses } : {}) },proposalId);
      const choice: Choice = { proposalId,
        source:(direction==='combined'?report.budget.composerSource:report.budget.improverSource)??'isolated',
        method,changeId: change.changeId, revision: change.revision, direction, ...reasoning, parents,references,
        eligible: false, reason: 'PENDING_EXECUTION' };
      round.candidates.push(choice);
      registration.pending=undefined;
      checkpoint();
      return choice;
    };
    const register = (direction:Choice['direction'], suggestion:Suggestion, parents:Choice['parents'],method:Choice['method'],references?:Choice['references'])=>{
      registration.pending={proposalId:randomUUID(),direction,suggestion,parents,method,references};
      checkpoint();
      return publish(registration.pending);
    };
    if (registration.pending) publish(registration.pending);
    return register;
  }

  function triedBefore() {
    return new Set(report.rounds.flatMap(item=>item.candidates.map(choice=>
      archivedContent(ports.archivedRevision,plan,choice).trim())));
  }

  async function batch(round:ExplorationRound) {
    progress?.('propose');
    const previous=report.rounds.at(-2);
    const repairing=previous?.requestId===round.requestId;
    const register=registerFor(round);
    const tried=triedBefore();
    if (unknown.length) {
      const gap=base.attempts?.at(-1)?.status==='rejected'?'REVIEW_UNAVAILABLE':'INSUFFICIENT_EVIDENCE';
      if (!round.gaps.includes(gap)) round.gaps.push(gap);
    }
    const proposed=round.proposed??=[];
    const availableDirections=round.candidates.some(item=>item.direction==='combined')||round.selection?[]:
      directions.filter(direction=>!proposed.includes(direction)&&(!repairing||
        previous.candidates.some(choice=>choice.direction===direction&&actionable(choice))));
    const origin=parent?Object.freeze(parentOf(parent)):undefined;
    const sources=availableDirections.map(direction=>({
      direction,
      rows:direction==='invariant' ? [...input.findings,...observations.map(item=>({
        id:item.criterionId, observation:item.reason, path:item.artifactPath, quote:item.quote, items:item.itemIds, gap:item.gap,
      }))] : [{id:'correction',observation:ports.assets.correctionText(plan.project,plan.source!)}],
    }));
    const options=sources.map(({direction,rows})=>Object.freeze({
      direction,method:start===null?'create' as const:'refine' as const,start:origin,
      evidence:Object.freeze(rows.map(row=>row.id)),
    }));
    const pending=availableDirections.length ? structuredClone( strategy.batch(Object.freeze({
      goal,available:Object.freeze(options),repairing,
      history:Object.freeze(report.rounds.flatMap(item=>item.candidates.map(({direction,revision,eligible,reason})=>
        Object.freeze({direction,revision,eligible:!!eligible,reason})))),remainingSessions:maxSessions-report.sessions,
      remainingRounds:maxRounds-report.rounds.length,round:report.rounds.length,
    }))) : [];
    if (availableDirections.length && (!pending.length || new Set(pending.map(p=>p.direction)).size!==pending.length ||
        pending.some(p=>{
          const allowed=options.find(option=>option.direction===p.direction);
          return !allowed || p.start?.changeId!==origin?.changeId || p.start?.revision!==origin?.revision ||
            (p.method!==allowed.method && !(p.method==='simplify' && allowed.method==='refine')) ||
            !Array.isArray(p.evidence) || !p.evidence.length && allowed.evidence.length>0 ||
            new Set(p.evidence).size!==p.evidence.length || p.evidence.some(id=>!allowed.evidence.includes(id));
        }))) throw new CoreError('INVALID_ARGUMENT','Strategy requested an unapproved proposal, start or evidence.');
    const unallocated=()=>round.candidates.filter(choice=>!choice.allocation).length*branchCost;
    const shared=reviewMinimum(report,plan,round,round.candidates.length+pending.length,input.repetitions);
    if (pending.length && pending.length*(proposerCost+branchCost)+unallocated()+shared>maxSessions-report.sessions)
      throw new CoreError('SESSION_LIMIT','The complete proposal batch exceeds the remaining budget.');
    for (const [index,option] of pending.entries()) {
      const {direction,method}=option;
      protect((pending.length-index-1)*(proposerCost+branchCost)+unallocated()+branchCost+shared);
      const failed = repairing ? previous.candidates.find(item => item.direction === direction && actionable(item)) : undefined;
      if (repairing && !failed) continue;
      const rejected = failed && rejection(evaluation, failed, baseline, ports, bundle);
      const materials = rejected ? { ...files, ...rejected.files } : files;
      const evidence=sources.find(item=>item.direction===direction)!.rows.filter(row=>option.evidence.includes(row.id));
      if (!evidence.length) {
        if (!unknown.length) round.gaps.push('NO_OBSERVED_FAILURE');
        proposed.push(direction);
        checkpoint();
        continue;
      }
      const suggestion = await propose({ ...context, materials }, round.attempts, 'proposer',
        { ...common, direction, method, evidence, ...(rejected ? { rejected: rejected.feedback } : {}) },
        report.rounds.length,
        value => exact(value, ['keep']) && note(value.keep) ? { keep: value.keep } : proposal(value, evidence.map(item => item.id), [original, start]));
      if (signal.aborted) return;
      proposed.push(direction);
      if (!suggestion) round.gaps.push(round.attempts.at(-1)?.reason ?? 'PROPOSAL_UNAVAILABLE');
      else if ('keep' in suggestion) round.gaps.push(suggestion.keep);
      else if (tried.has(suggestion.content.trim())) round.gaps.push('REPEATED_PROPOSAL');
      else {
        register(direction,suggestion,parent?[parentOf(parent)]:[],method,
          failed?.verification ? [failed.verification] : undefined);
        tried.add(suggestion.content.trim());
        continue;
      }
      checkpoint();
    }
    protect(0);
  }

  async function compose(round:ExplorationRound,tested:Tested[]) {
    const tried=triedBefore();
    protect(branchCost+reviewMinimum(report,plan,undefined,1,input.repetitions));
    const trials=tested.map(({choice})=>evaluation.trialEvidence(choice.verification!).trial);
    const evidence=trials.map((trial,i)=>evaluation.reviewEvidence(trial,'revision'+i,bundle));
    const materials=Object.assign({},files,...evidence.map(item=>item.files));
    const candidates = tested.map(({ content, run, choice },i) => ({ ...parentOf(choice), content,
      trace:evidence[i].trace, criteria: trials[i].criteria, comparisons: run.comparisons, quality: run.blind }));
    const composed = await propose({...context,materials}, round.attempts, 'composer', { ...common, original, candidates },
      report.rounds.length,
      value => {
        if (!exact(value, ['choice','reason','proposal']) || !note(value.reason)) return;
        const { choice, reason } = value;
        const composition: ExplorationRound['composition'] = choice === 'first' || choice === 'second' ||
          choice === 'baseline' || choice === 'combine' ? { choice, reason } : undefined;
        if (!composition) return;
        if (choice !== 'combine') return value.proposal === null ? { composition } : undefined;
        const combined = proposal(value.proposal, plan.criteria.map(item => item.id), [original, start, ...tested.map(item => item.content)]);
        return combined ? { composition, combined } : undefined;
      });
    protect(0);
    if (signal.aborted) return;
    if (composed?.combined && tried.has(composed.combined.content.trim())) round.gaps.push('REPEATED_PROPOSAL');
    else if (!composed) round.gaps.push(round.attempts.at(-1)?.reason ?? 'COMPOSITION_UNAVAILABLE');
    else {
      round.composition = {...composed.composition,source:report.budget.composerSource??'isolated'};
      if (composed.combined) {
        round={requestId:round.requestId,reason:round.reason,startFrom:round.startFrom,
          attempts:[],candidates:[],gaps:[]};
        report.rounds.push(round);
        registerFor(round)('combined',composed.combined,tested.map(item=>parentOf(item.choice)),'compose');
        return round;
      }
    }
    checkpoint();
  }

  return {start,batch,compose};
}
