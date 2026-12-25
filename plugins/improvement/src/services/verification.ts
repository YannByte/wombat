import type { MethodOptions } from '../improver.js';
import { CoreError } from '@wombat/runtime/contracts';
import { digest } from '@wombat/runtime';
import { selectedFocus, verificationTarget, type DiagnosisSelection } from '@wombat/diagnosis';
import {
  assessedPair,
  matchesEntry,
  originalNeedsTest,
  requiredEntry,
  type EvaluationRequest,
} from '@wombat/evaluation';
import type { SuiteResult } from '@wombat/evaluation/contracts';
import type { EvaluationCase, CaseResult, ChangeResult } from '@wombat/workspace/contracts';
import type { WorkspaceRequest } from '@wombat/workspace';
import type { Command, EvaluationResult, ImprovementResult, ExplorationResult } from '../contracts.js';
import { eligibility } from '../selection.js';

type Match = { kind: 'match'; item: EvaluationCase; goal: string };
type Baseline = { match: Match; kind: 'baseline'; ready: boolean; suite: SuiteResult; item: EvaluationCase };
type Test = {
  prior: SuiteResult;
  required: string;
  kind: 'test';
  ready: boolean;
  evaluation: EvaluationResult;
  item: EvaluationCase;
};
export type VerificationPlan = Match | Baseline | Test;
type Request = Extract<
  WorkspaceRequest | EvaluationRequest | Command,
  {
    action:
      | 'case_list'
      | 'case_get'
      | 'suite_plan'
      | 'suite_status'
      | 'evaluation_status'
      | 'improvement_plan'
      | 'exploration_status';
  }
>;
type Ports = {
  entryComparison(): MethodOptions;
  request(
    input: Request,
    query: { signal?: AbortSignal },
  ): Promise<CaseResult | EvaluationResult | SuiteResult | ExplorationResult>;
  material(project: string, name: string): string | null | undefined;
};
const invalid = () => new CoreError('CHECK_CONFLICT', 'Plan or evidence changed.');

export function verificationService(operations: Ports) {
  async function prepare(s: DiagnosisSelection, project: string, signal: AbortSignal) {
    const target = verificationTarget(s);
    if (target.kind !== 'entry') return target;
    const item = await matchingTask(project, target.source, (c) => matchesEntry(c, target), signal);
    return item
      ? ({ kind: 'match', item, goal: target.expectedChange } as const)
      : ({ kind: 'missing' } as const);
  }

  async function matchingTask(
    project: string,
    target: string,
    matches: (item: EvaluationCase) => boolean,
    signal: AbortSignal,
  ) {
    // A similar name or a shared command does not establish the same task.
    const list = await operations.request(
      { action: 'case_list', project, status: 'active', caseType: 'task' },
      { signal },
    );
    if (list.kind !== 'case') throw invalid();
    let match: EvaluationCase | undefined;
    for (const c of list.cases.filter((c) => c.target === target && c.health === 'ready')) {
      signal.throwIfAborted();
      const result = await operations.request({ action: 'case_get', project, caseId: c.caseId }, { signal });
      if (result.kind !== 'case') throw invalid();
      const item = result.item;
      if (!item || !matches(item) || item.revision !== c.revision || item.status !== 'active') continue;
      if (match) return;
      match = item;
    }
    return match;
  }

  async function modelPlan(
    project: string,
    s: DiagnosisSelection,
    match: Match,
    model: string,
    signal: AbortSignal,
    prior?: SuiteResult,
  ): Promise<Test | Baseline> {
    if (!model.trim() || !s.issue || s.archived) throw invalid();
    const { item, goal } = match;
    const f = selectedFocus(s);
    if (!f || f.source !== item.target || f.expectedChange !== goal || f.kind !== 'detour') throw invalid();
    // An unresolved lead can authorize a single-version check only. Never
    // continue into a proposal just because the baseline command succeeded.
    if (!prior) {
      const suite = await operations.request(
        {
          action: 'suite_plan',
          mode: 'regression',
          project,
          agent: 'codex',
          model,
          reviewerModel: model,
          caseIds: [item.caseId],
          repetitions: 1,
        },
        { signal },
      );
      if (
        suite.kind !== 'suite' ||
        suite.project !== project ||
        suite.agent !== 'codex' ||
        suite.models.length !== 1 ||
        suite.models[0] !== model ||
        suite.userFiles.length ||
        suite.rows.length !== 1 ||
        suite.rows[0].revision !== item.revision ||
        suite.rows[0].caseId !== item.caseId
      )
        throw invalid();
      return {
        kind: 'baseline',
        item,
        suite,
        match,
        ready: suite.status === 'planned' && suite.rows[0].status === 'pending',
      };
    }
    // The next decision concerns the current, frozen task. Never promote
    // a historical symptom to a cause, or transmit the source conversation.
    const row = prior.rows[0];
    const required = f.alternative && requiredEntry(item, f.alternative);
    if (
      !f.alternative ||
      !required ||
      prior.project !== project ||
      !originalNeedsTest(item, f.alternative, prior)
    )
      throw invalid();
    const original = prior.rows[0].trials?.[0];
    if (!original) throw invalid();
    const source = await operations.request(
      { action: 'evaluation_status', evaluationId: original.evaluationId, runId: original.runId },
      { signal },
    );
    if (
      source.kind !== 'evaluation' ||
      source.run?.baseline?.assessmentId !== original.assessmentId ||
      source.plan.project !== project ||
      source.plan.fixture?.revision !== item.revision ||
      source.plan.fixture.caseId !== item.caseId
    )
      throw invalid();
    const evaluation = await operations.request(
      {
        action: 'improvement_plan',
        project,
        agent: 'codex',
        model,
        improverSource: 'isolated',
        improverModel: model,
        reviewerModel: model,
        goal: goal + ' Required entry: ' + f.alternative,
        paths: [item.target],
        caseId: item.caseId,
        revision: item.revision,
        options: operations.entryComparison(),
      },
      { signal },
    );
    if (
      evaluation.kind !== 'evaluation' ||
      !evaluation.improvement ||
      evaluation.plan.project !== project ||
      evaluation.plan.fixture?.revision !== item.revision ||
      evaluation.plan.fixture.caseId !== item.caseId ||
      evaluation.plan.snapshotSha256 !== source.plan.snapshotSha256 ||
      evaluation.plan.promptSha256 !== source.plan.promptSha256 ||
      evaluation.plan.model !== model ||
      evaluation.plan.agent !== 'codex' ||
      evaluation.plan.userFiles?.length
    )
      throw invalid();
    return {
      kind: 'test',
      item,
      evaluation,
      prior,
      required: required.id,
      ready: evaluation.plan.status === 'ready' && !evaluation.improvement.improverGap,
    };
  }

  async function check(
    project: string,
    plan: Test | Baseline,
    selected: DiagnosisSelection,
    signal: AbortSignal,
  ) {
    if (!plan.ready) throw invalid();
    const cases = await operations.request(
      { action: 'case_list', project, status: 'active', caseType: 'task' },
      { signal },
    );
    if (
      cases.kind !== 'case' ||
      !cases.cases.some(
        (item) =>
          item.caseId === plan.item.caseId && item.revision === plan.item.revision && item.health === 'ready',
      )
    )
      throw invalid();
    const current = selectedFocus(selected);
    const text = operations.material(project, plan.item.target);
    if (
      !current?.version ||
      current.source !== plan.item.target ||
      text == null ||
      digest(text) !== current.version
    )
      throw invalid();
  }

  async function next(
    project: string,
    selected: DiagnosisSelection,
    plan: Baseline,
    baseline: SuiteResult,
    signal: AbortSignal,
  ) {
    const entry = selectedFocus(selected)?.alternative;
    if (!entry || !originalNeedsTest(plan.item, entry, baseline)) return;
    const result = await modelPlan(project, selected, plan.match, baseline.models[0], signal, baseline);
    if (result.kind === 'test') return result;
  }

  async function recommendation(
    plan: Test,
    history: ImprovementResult,
    review: ChangeResult,
    signal: AbortSignal,
  ) {
    if (history.status !== 'stopped' || history.decision !== 'verify' || !('baseline' in history.source))
      return;
    const base = history.source.baseline;
    const matches = history.attempts.filter(
      (a) => a.revision?.changeId === review.changeId && a.revision.revision === review.revision,
    );
    const attempt = matches[0];
    if (matches.length !== 1 || !attempt.evidence) return;
    const pair = await assessedPair(
      plan.item,
      review,
      attempt.evidence,
      base,
      async (evaluationId, runId) => {
        const reply = await operations.request(
          { action: 'evaluation_status', evaluationId, runId },
          { signal },
        );
        return reply.kind === 'evaluation' ? reply : undefined;
      },
    );
    if (!pair) return;
    const verified =
      !history.gaps.length &&
      attempt.rechecks?.every((r) => r.passed) !== false &&
      eligibility(pair.run) === 'improved' &&
      pair.run.comparisons.some(
        (c) => c.criterionId === plan.required && c.mandatory !== false && c.outcome === 'improved',
      );
    return { rows: pair.rows, proof: verified ? pair.run.candidate : undefined };
  }

  async function interrupted(project: string, plan: Baseline | Test) {
    const result: { originalComplete?: boolean; id?: string; runId?: string } = {};
    try {
      let id: string;
      let runId: string | undefined;
      if (plan.kind === 'baseline') {
        id = plan.suite.suiteRunId;
        const suite = await operations.request({ action: 'suite_status', project, suiteRunId: id }, {});
        if (suite.kind !== 'suite' || suite.suiteRunId !== id || suite.project !== project) return result;
        if (suite.status === 'completed') {
          result.originalComplete = true;
          return result;
        }
        if (suite.status !== 'interrupted' && suite.status !== 'stopped') return result;
      } else {
        const evaluationId = plan.evaluation.plan.evaluationId;
        const original = await operations.request({ action: 'evaluation_status', evaluationId }, {});
        if (original.kind !== 'evaluation' || original.plan.project !== project || !original.run)
          return result;
        if (original.run.status === 'completed') {
          result.originalComplete = true;
          const baseline = original.run.baseline;
          if (!baseline) return result;
          const exploration = await operations.request({ action: 'exploration_status', baseline }, {});
          if (
            exploration.kind !== 'exploration' ||
            exploration.baseline.assessmentId !== baseline.assessmentId ||
            !['CANCELLED', 'STOPPED', 'PAUSED'].includes(exploration.reason ?? '')
          )
            return result;
          id = exploration.explorationId;
        } else {
          if (!['interrupted', 'paused', 'cancelled', 'stopped'].includes(original.run.status)) return result;
          id = evaluationId;
          runId = original.run.runId;
        }
      }
      return { ...result, id, runId };
    } catch (error) {
      if (!(error instanceof CoreError)) throw error;
      return result;
    }
  }
  return { prepare, modelPlan, check, next, recommendation, interrupted };
}
