import { relative, isAbsolute } from 'node:path';
import {
  CoreError,
  type ChangeResult,
  type EvaluationCase,
  type ImprovementResult,
  type SuiteResult,
} from '../contracts.js';
import { t, label } from '../copy/index.js';
import type { Options, Terminal } from '../ports.js';
import { terminal } from '../session.js';
import { workspaceCommand } from '../commands/entry.js';
import { execute } from '../commands/execution.js';
import { action } from '../render/tasks.js';
import { reviewLines } from '../render/report.js';
import { changeRef } from '../commands/references.js';
import { type Selection } from './diagnosis.js';

type Rule = { kind: 'rule'; target: string; sessions: number; finding: NonNullable<Options['finding']> };
type VerificationPlan = import('@wombat/improvement').VerificationPlan;
type Match = Extract<VerificationPlan, { kind: 'match' }>;
type Baseline = Extract<VerificationPlan, { kind: 'baseline' }>;
type Test = Extract<VerificationPlan, { kind: 'test' }>;
export type Plan = Rule | Match | Test | Baseline | { kind: 'lead' | 'missing' | 'manual' | 'absent' };
export type Outcome = {
  next?: Test;
  stopped?: boolean;
  blocked?: boolean;
  report: Record<string, unknown>;
  review?: ChangeResult;
  ref: string;
  baseline?: SuiteResult;
  comparison?: ImprovementResult['observations'];
  canApply: boolean;
};
const invalid = () => new CoreError('CHECK_CONFLICT', 'Plan or evidence changed.');

export async function prepare(s: Selection, project: string, signal: AbortSignal): Promise<Plan> {
  const target = await terminal().operations.verification.prepare(s, project, signal);
  if (target.kind !== 'rule') return target;
  const { finding } = target;
  const reply = await workspaceCommand(
    'improve',
    { project, method: 'rules', finding, dryRun: true },
    { signal },
  );
  if (reply.kind !== 'preview' || typeof reply.data.target !== 'string' || reply.data.maxSessions !== 0)
    throw invalid();
  const path = target.source ?? reply.data.target;
  return {
    kind: 'rule',
    target: isAbsolute(path) ? relative(project, path) : path,
    sessions: reply.data.maxSessions,
    finding,
  };
}

export function modelPlan(
  project: string,
  s: Selection,
  match: Match,
  model: string,
  signal: AbortSignal,
): Promise<Baseline | Test> {
  return terminal().operations.verification.modelPlan(project, s, match, model, signal);
}

function criteria(item: EvaluationCase) {
  return (item.criteria ?? []).map((c) =>
    [
      t(c.purpose === 'preserve' ? 'cli.tui.preserve' : 'cli.tui.improve'),
      c.id,
      c.kind === 'command' ? c.command : c.kind === 'content' ? c.rubric : c.path,
    ].join(' · '),
  );
}
export function planLines(plan: Plan) {
  if (plan.kind === 'rule') return [t('cli.tui.rulePlan', { path: plan.target, sessions: plan.sessions })];
  if (plan.kind === 'match') return [plan.item.title, t('cli.tui.typeModel')];
  if (plan.kind === 'baseline') {
    const { item, suite } = plan;
    const row = suite.rows[0];
    return [
      t('cli.tui.baselinePlan', { model: suite.models[0], sessions: suite.maxSessions }),
      t('cli.tui.baselineMaterials'),
      t(suite.estimatedSessions === 1 ? 'cli.tui.baselineOne' : 'cli.tui.baselineEstimate', {
        estimate: suite.estimatedSessions,
      }),
      t('cli.tui.isolation'),
      item.title,
      item.prompt,
      item.target,
      ...item.inputs.map((i) => i.path),
      ...criteria(item),
      row.reason && label(row.reason),
      row.environmentError,
    ].filter((v): v is string => !!v);
  }
  if (plan.kind === 'test') {
    const { plan: p, improvement } = plan.evaluation;
    const budget = terminal().operations.facts.improvementBudget(plan.evaluation, improvement!);
    return [
      t('cli.tui.proposal', { model: p.model, sessions: budget.allowed }),
      t('cli.tui.materials'),
      t('cli.tui.forecast', { estimate: budget.estimated }),
      t('cli.tui.cumulative', { total: plan.prior.sessions + budget.allowed }),
      t('cli.tui.isolation'),
      plan.item.title,
      plan.item.prompt,
      improvement!.budget.goal,
      [p.target, ...p.inputs.map((i) => i.path)].join(' · '),
      ...criteria(plan.item),
      t('cli.tui.preserve') + ' · ' + improvement!.budget.preserve,
      p.capabilityGap,
      p.environmentError,
      improvement!.improverGap && t('cli.tui.blocked'),
    ].filter((v): v is string => !!v);
  }
  return [
    t(
      plan.kind === 'absent'
        ? 'cli.tui.absent'
        : plan.kind === 'manual'
          ? 'cli.tui.noRepair'
          : plan.kind === 'missing'
            ? 'cli.tui.noCase'
            : 'cli.tui.noProof',
    ),
  ];
}
export function enabled(plan: Plan): plan is Rule | Test | Baseline {
  return plan.kind === 'rule' || ((plan.kind === 'baseline' || plan.kind === 'test') && plan.ready);
}

export async function verify(
  project: string,
  plan: Plan,
  signal: AbortSignal,
  selected: Selection,
  progress?: (phase: string) => void,
): Promise<Outcome> {
  if (!enabled(plan)) throw invalid();
  const { operations } = terminal();
  if (plan.kind !== 'rule') await operations.verification.check(project, plan, selected, signal);
  if (plan.kind === 'baseline') {
    const { suiteRunId: id } = plan.suite;
    await execute(action(plan.suite), { project }, signal, true, true, progress);
    signal.throwIfAborted();
    const baseline = await operations.request(
      { action: 'suite_status', project, suiteRunId: id },
      { signal },
    );
    if (baseline.kind !== 'suite' || baseline.suiteRunId !== id) throw invalid();
    const ref = operations.references?.remember(project, [{ kind: 'R', id }])[0] ?? id;
    const result = { baseline, ref, canApply: false, report: {} };
    progress?.('preparing');
    try {
      const next = await operations.verification.next(project, selected, plan, baseline, signal);
      return { ...result, next };
    } catch {
      signal.throwIfAborted();
      return { ...result, blocked: true };
    }
  }
  let id: string;
  let history: ImprovementResult | undefined;
  if (plan.kind === 'rule') {
    const result = await workspaceCommand(
      'improve',
      { project, method: 'rules', finding: plan.finding },
      { signal },
    );
    if (result.kind !== 'repair') throw invalid();
    id = result.record.explorationId;
  } else {
    const result = await execute(action(plan.evaluation), { project }, signal, true, true, progress);
    signal.throwIfAborted();
    const value = result.data;
    if (
      !value ||
      typeof value !== 'object' ||
      !('explorationId' in value) ||
      typeof value.explorationId !== 'string'
    )
      return { report: { reason: result.summary }, canApply: false, ref: plan.evaluation.plan.evaluationId };
    id = value.explorationId;
    if ('kind' in value && value.kind === 'improvement') history = value as ImprovementResult;
  }
  const { data, review } = await operations.report({ project, id, sections: ['details'] }, (q) =>
    operations.request(q, { signal }),
  );
  const report = data as Record<string, unknown>;
  const ref = operations.references?.remember(project, [{ kind: 'R', id }])[0] ?? id;
  const comparison =
    plan.kind === 'test' && history && review
      ? await operations.verification.recommendation(plan, history, review, signal)
      : undefined;
  const candidate = review && comparison?.proof ? { ...review, verification: comparison.proof } : review;
  const canApply =
    candidate?.status === 'proposed' &&
    !!candidate.diff &&
    !candidate.unverifiedPaths?.length &&
    (plan.kind === 'rule' ? report.verifiedRevision === 'static' : !!comparison?.proof);
  if (canApply) await operations.request({ ...adoption(candidate), preview: true }, { signal });
  return {
    report,
    review: candidate,
    comparison: comparison?.rows,
    ref,
    canApply,
  };
}

const statusLabel = (value: string) =>
  label(value === 'pass' ? 'passed' : value === 'fail' ? 'failed' : 'unconfirmed');

export function outcomeLines(result: Outcome) {
  const { review, report, ref } = result;
  const usage = (sessions: unknown) =>
    typeof sessions === 'number' ? t('cli.tui.usedSessions', { sessions }) : t('cli.tui.unknownUsage');
  const lookup = t('cli.tui.lookup', { ref });
  if (result.stopped)
    return [
      t('cli.tui.stopped'),
      usage(report.sessions),
      ...(report.originalComplete ? [t('cli.tui.originalComplete')] : []),
      ref ? lookup : t('cli.tui.noStoppedRun'),
    ];
  if (result.baseline) {
    const row = result.baseline.rows[0];
    return [
      lookup,
      usage(result.baseline.sessions),
      t('cli.tui.baselineOnly'),
      result.blocked && t('cli.tui.replan'),
      row.title + ' · ' + label(row.status),
      ...(row.criteria?.map(
        (c) =>
          c.criterionId +
          ' · ' +
          label(c.status === 'pass' ? 'passed' : c.status === 'fail' ? 'failed' : 'unconfirmed'),
      ) ?? []),
      row.reason && label(row.reason),
      row.environmentError,
    ].filter((v): v is string => !!v);
  }
  const tasks = result.comparison ?? (report.tasks as ImprovementResult['observations']);
  return [
    lookup,
    usage(report.verifiedRevision === 'static' ? 0 : report.sessions),
    report.verifiedRevision === 'static'
      ? t('cli.tui.passed')
      : result.comparison
        ? t('cli.tui.comparison')
        : reviewLines(report, true).join('\n'),
    ...(tasks?.map((row) =>
      [row.criterionId, statusLabel(row.before) + ' → ' + statusLabel(row.after), label(row.outcome)].join(
        ' · ',
      ),
    ) ?? []),
    (report.gaps as string[] | undefined)?.includes('ISSUE_REPRODUCTION_UNVERIFIED') &&
      t('cli.diagnosis.unverified'),
    !result.canApply && t('cli.tui.blocked'),
    !result.comparison &&
      report.verifiedRevision !== 'static' &&
      report.reason &&
      label(String(report.reason)),
    result.canApply && result.comparison && t('cli.tui.scopeOnly'),
    review && t('cli.tui.notApplied'),
    review?.diff,
  ].filter((v): v is string => !!v);
}

function adoption({ project, changeId, revision, activationVersion, verification }: ChangeResult) {
  return {
    action: 'change_apply' as const,
    project,
    changeId,
    revision,
    activationVersion,
    ...(verification ? { verification } : {}),
  };
}

export async function apply(io: Terminal, project: string, result: Outcome, signal: AbortSignal) {
  const { review } = result;
  if (!review || !result.canApply || review.project !== project) throw invalid();
  const change = await io.operations.request(adoption(review), { signal });
  if (change.kind !== 'change' || change.status !== 'applied' || !change.receiptId) throw invalid();
  const item = changeRef(change);
  return (item && io.operations.references?.remember(project, [item])[0]) || change.receiptId;
}

// The execution signal has already been aborted. Follow only persisted,
// read-only links. A completed baseline is never the cancelled exploration.
export async function stopped(project: string, plan: Plan): Promise<Outcome | undefined> {
  if (plan.kind !== 'test' && plan.kind !== 'baseline') return;
  const { operations } = terminal();
  const { id, runId, originalComplete } = await operations.verification.interrupted(project, plan);
  const ref = id ? (operations.references?.remember(project, [{ kind: 'R', id, runId }])[0] ?? id) : '';
  return { stopped: true, canApply: false, ref, report: { originalComplete } };
}
