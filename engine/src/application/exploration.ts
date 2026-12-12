import path from 'node:path';
import { CoreError } from '@wombat/protocol';
import type { AgentRequest, EvaluationRun, ExplorationRound } from '@wombat/protocol';
import { proposeExploration } from '../domains/change/index.js';
import { advise, exact, note, openExploration, requireVerifiedChange, evaluationAction, referencedBaseline,
  verifyHost, verifyWorkspace, correctionText, type EvaluationPorts } from '../domains/evaluation/index.js';

type Request = Extract<AgentRequest['params'], { action: 'exploration_run' | 'exploration_status' }>;
type Choice = ExplorationRound['candidates'][number];
type Suggestion = Pick<Choice, 'hypothesis' | 'scope' | 'counterexample' | 'evidence'> & { content: string };
const fields = ['content','hypothesis','scope','counterexample','evidence'];
const proposalContract = 'Return exactly content (full replacement text for the allowed target), hypothesis (observable effect), scope, counterexample and evidence (one supplied evidence ID). Each field except content is a single line up to 512 characters.';
const parentOf = ({ changeId, revision }: Choice) => ({ changeId, revision });

function proposal(value: unknown, evidenceIds: string[], exclude: (string | null)[]): Suggestion | undefined {
  if (!exact(value, fields)) return;
  const { content, hypothesis, scope, counterexample, evidence } = value;
  if (typeof content !== 'string' || !content.trim() || content.includes('\0') || exclude.includes(content) ||
      !note(hypothesis) || !note(scope) || !note(counterexample) || !note(evidence) || !evidenceIds.includes(evidence)) return;
  return { content, hypothesis, scope, counterexample, evidence };
}

function eligibility(run?: EvaluationRun) {
  if (run?.status !== 'completed' || !run.candidate) return run?.reason ?? 'EXECUTION_INCOMPLETE';
  const rejected = run.comparisons.find(item => ['unconfirmed','regressed','criterion_failed'].includes(item.outcome));
  if (rejected) return rejected.outcome;
  return run.comparisons.some(item => item.outcome === 'improved') ? 'improved' : 'NO_IMPROVEMENT';
}

export async function explore(request: Request, ports: EvaluationPorts, outer?: AbortSignal, progress?:(message:string)=>void) {
  const { baseline } = request;
  const { report, work } = openExploration(baseline, request.action === 'exploration_run' ? request : undefined);
  if (!work) return report;
  const { record, round, checkpoint, expires, parent } = work;
  const { plan } = record;
  const { goal, preserve, directions, maxRounds, maxSessions } = report.budget;
  const deadline = AbortSignal.timeout(Math.max(1, expires - Date.now()));
  const signal = outer ? AbortSignal.any([deadline, outer]) : deadline;
  const reserveSession = () => {
    if (signal.aborted || Date.now() >= expires) throw new CoreError('CANCELLED', 'Exploration stopped.');
    if (report.sessions >= maxSessions) throw new CoreError('SESSION_LIMIT', 'Exploration session budget exhausted.');
    report.sessions++;
    progress?.('session '+report.sessions+'/'+maxSessions);
    checkpoint();
    if (report.status !== 'running') throw new CoreError('EXPLORATION_EXPIRED', 'The exploration time budget is exhausted.');
  };
  const scoped = { ...ports, reserveSession };
  const stop = (reason: string) => { report.status = 'stopped'; report.reason = reason; };
  try {
    const { host, binding } = await verifyHost(plan, ports, signal);
    const context = { host, binding, model: plan.model, timeoutMs: plan.trialTimeoutMs, signal, reserveSession };
    const original = verifyWorkspace(record, ports).candidate.baseline;
    const base = referencedBaseline({ ...plan, baseline })!;
    const verifyPrior = (choice: Choice) => requireVerifiedChange(choice.verification!, {
      ...parentOf(choice), project: plan.project, baseline,
    });
    if (parent) verifyPrior(parent);
    const start = parent ? ports.candidate(parent.changeId, parent.revision).candidate : original;
    const observations = base.criteria.filter(item => item.status === 'fail' &&
      plan.criteria.some(rule => rule.id === item.criterionId && rule.purpose === 'improve'));
    const { advice } = ports.lessons(plan, true);
    const common = { goal, preserve, target: plan.target, current: start, task: record.request.prompt,
      ...(advice.length ? { lessons: advice } : {}) };
    const drafts: { direction: Choice['direction']; suggestion: Suggestion }[] = [];
    for (const direction of directions) {
      const evidence = direction === 'invariant' ? observations.map(item => ({
        id: item.criterionId, observation: item.reason, path: item.artifactPath, quote: item.quote, items: item.itemIds,
      })) : [{ id: 'correction', observation: correctionText(plan.project, plan.source!) }];
      if (!evidence.length) { round.gaps.push('NO_OBSERVED_FAILURE'); continue; }
      const suggestion = await advise(context, round.attempts, 'proposer', { ...common, direction, evidence },
        proposalContract + ' When applicable include the exact lesson practice as a separate line. Current task constraints take priority. Suggest a transferable process step for invariant or a scoped rule for domain-specific. To retain the current file return {"keep":"reason"}.',
        value => exact(value, ['keep']) && note(value.keep) ? { keep: value.keep } : proposal(value, evidence.map(item => item.id), [original, start]));
      if (!suggestion) round.gaps.push(round.attempts.at(-1)?.reason ?? 'PROPOSAL_UNAVAILABLE');
      else if ('keep' in suggestion) round.gaps.push(suggestion.keep);
      else drafts.push({ direction, suggestion });
      checkpoint();
    }
    const tested: { content: string; run: EvaluationRun; choice: Choice }[] = [];
    const freeze = async (direction: Choice['direction'], suggestion: Suggestion, parents: Choice['parents']) => {
      if (signal.aborted || Date.now() >= expires) return;
      verifyWorkspace(record, ports);
      const { content, ...reasoning } = suggestion;
      const proposal = { before: start, after: content };
      const { uses } = ports.lessons({ ...plan, criteria: record.request.criteria }, true, proposal);
      const change = proposeExploration(plan.project, path.join(plan.project, plan.target), original, content, goal,
        { baseline, parents, ...(uses.length ? { lessonUses: uses } : {}) });
      const choice: Choice = { changeId: change.changeId, revision: change.revision, direction, ...reasoning, parents,
        eligible: false, reason: 'PENDING_EXECUTION' };
      round.candidates.push(choice);
      checkpoint();
      const { prompt, files, source } = record.request;
      const child = await evaluationAction({ action: 'evaluation_plan', ...parentOf(choice), host: plan.host, model: plan.model,
        effectiveScope:plan.effectiveScope,userFiles:record.request.userFiles,criteria: record.request.criteria, lessons: plan.lessons, taskKey: plan.taskKey, prompt, files, source, baseline, blind: plan.blind, trialTimeoutMs: plan.trialTimeoutMs,
        runTimeoutMs: plan.runTimeoutMs, maxAttempts: plan.maxAttempts }, { ...scoped, proposal }, signal);
      choice.evaluationId = child.plan.evaluationId;
      checkpoint();
      return { content, choice, evaluationId: child.plan.evaluationId };
    };
    const evaluate = async ({ content, choice, evaluationId }: NonNullable<Awaited<ReturnType<typeof freeze>>>) => {
      if (signal.aborted || Date.now() >= expires) { choice.reason = 'CANCELLED'; return; }
      const { run } = await evaluationAction({ action: 'evaluation_run', evaluationId,
        requestId: round.requestId }, scoped, signal);
      choice.verification = run?.candidate;
      choice.reason = eligibility(run);
      if (choice.reason === 'improved') {
        verifyPrior(choice);
        choice.eligible = true;
        report.recommended.push(choice.verification!);
      }
      if (run?.status === 'completed' && run.comparisons.length === plan.criteria.length &&
          run.comparisons.every(item => item.outcome !== 'unconfirmed')) tested.push({ content, run, choice });
      checkpoint();
    };
    // Lock every proposed revision against the same reference before exposing any new task result.
    const frozen = [];
    for (const draft of drafts) {
      const item = await freeze(draft.direction, draft.suggestion, parent ? [parentOf(parent)] : []);
      if (item) frozen.push(item);
    }
    for (const item of frozen) await evaluate(item);
    if (tested.length === 2 && !signal.aborted) {
      const candidates = tested.map(({ content, run, choice }) => ({ ...parentOf(choice), content,
        criteria: run.trials.at(-1)?.criteria, comparisons: run.comparisons, quality: run.blind }));
      const composed = await advise(context, round.attempts, 'composer', { ...common, original, candidates },
        'Return exactly choice (baseline, first, second or combine), reason (one line up to 512 characters), and proposal (null unless combining). For a combined proposal use a criterion ID as evidence. ' + proposalContract,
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
      if (!composed) round.gaps.push(round.attempts.at(-1)?.reason ?? 'COMPOSITION_UNAVAILABLE');
      else {
        round.composition = composed.composition;
        checkpoint();
        if (composed.combined) {
          const merged = await freeze('combined', composed.combined, tested.map(item => parentOf(item.choice)));
          if (merged) await evaluate(merged);
        }
      }
    }
    verifyWorkspace(record, ports);
    report.recommended = [];
    for (const item of report.rounds.flatMap(value => value.candidates).filter(item => item.eligible)) {
      try { verifyPrior(item); }
      catch (error) {
        if (!(error instanceof CoreError)) throw error;
        round.gaps.push(error.code);
        continue;
      }
      report.recommended.push(item.verification!);
    }
    if (signal.aborted) stop(outer?.aborted ? 'CANCELLED' : 'EXPLORATION_EXPIRED');
    else if (report.sessions >= maxSessions) stop('SESSION_LIMIT');
    else if (!round.candidates.length) stop('NO_NEW_HYPOTHESIS');
    else if (!round.candidates.some(item => item.eligible)) stop(report.recommended.length ? 'RETAIN_EARLIER' : 'RETAIN_BASELINE');
    else if (report.rounds.length >= maxRounds) stop('ROUND_LIMIT');
    else report.status = 'ready';
  } catch (error) {
    if (error instanceof CoreError && ['CHANGE_CONFLICT', 'WORKSPACE_CONFLICT', 'CHANGE_UNVERIFIED'].includes(error.code)) {
      report.recommended = [];
    }
    stop(error instanceof CoreError ? error.code : 'EXPLORATION_FAILED');
    if (!(error instanceof CoreError)) throw error;
  } finally { checkpoint(); }
  return report;
}
