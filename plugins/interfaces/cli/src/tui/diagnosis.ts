import { relative, isAbsolute, sep } from 'node:path';
import { CoreError, type DiagnosisIssue, type DiagnosisResult, type OperationInput } from '../contracts.js';
import type { Operations, Query } from '../ports.js';
import { evidenceLabel, findingText, priority, verification } from '../render/diagnose.js';
import { t, label } from '../copy/index.js';
import { offlineReport } from '../render/report.js';

export type Selection = { run: DiagnosisResult; issue?: DiagnosisIssue; ref: string; archived: boolean };
const invalid = () => new CoreError('INVALID_RECORD', 'Invalid diagnosis result.');
async function read(ops: Operations, input: OperationInput, query: Query) {
  query.signal?.throwIfAborted();
  const value = await ops.request(input, query);
  query.signal?.throwIfAborted();
  if (value.kind !== 'diagnosis') throw invalid();
  return value;
}

export async function diagnosis(
  ops: Operations,
  project: string,
  cwd: string,
  query: Query,
  mode: 'files' | 'history' | { id: string },
) {
  const archived = typeof mode === 'object';
  const path = relative(project, cwd);
  const run = await read(
    ops,
    archived
      ? { action: 'diagnosis_issues', project, diagnosisId: mode.id }
      : {
          action: 'diagnose',
          project,
          configurationAgents: ['codex'],
          ...(path && path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path) ? { cwd } : {}),
          ...(mode === 'history' ? { history: '7d' } : {}),
        },
    { ...query, completedOnly: mode === 'history' },
  );
  const { diagnosisId, checkId } = run;
  const base = { kind: 'D' as const, id: diagnosisId, checkId };
  const ref = ops.references?.remember(project, [base])[0] ?? diagnosisId;
  const id = run.priority?.focus?.issueId ?? run.issues.find((i) => i.findingId)?.id;
  const selection = { run, ref, archived };
  return id ? selectIssue(ops, project, selection, id, query) : selection;
}

export async function selectIssue(
  ops: Operations,
  project: string,
  s: Selection,
  issueId: string,
  query: Query,
): Promise<Selection> {
  const { run } = s;
  const detail = await read(
    ops,
    { action: 'diagnosis_show', project, diagnosisId: run.diagnosisId, issueId },
    query,
  );
  const issue = detail.issues[0];
  if (
    !issue ||
    issue.id !== issueId ||
    detail.diagnosisId !== run.diagnosisId ||
    detail.checkId !== run.checkId
  )
    throw invalid();
  return {
    ...s,
    issue,
    run: { ...run, priority: detail.priority?.focus ? detail.priority : undefined, details: detail.details },
  };
}

// Fetch other pages only on demand. Selection and report anchors never depend on position.
export async function allIssues(ops: Operations, project: string, s: Selection, query: Query) {
  const { diagnosisId, total } = s.run;
  const issues = [...s.run.issues];
  const cursors = new Set<string>();
  let cursor = s.run.cursor;
  while (cursor) {
    if (cursors.has(cursor)) throw invalid();
    cursors.add(cursor);
    const page = await read(ops, { action: 'diagnosis_issues', project, diagnosisId, cursor }, query);
    if (
      page.diagnosisId !== diagnosisId ||
      page.checkId !== s.run.checkId ||
      !page.issues.length ||
      page.total !== total ||
      issues.length + page.issues.length > total
    )
      throw invalid();
    issues.push(...page.issues);
    cursor = page.cursor;
  }
  if (issues.length !== total || new Set(issues.map((i) => i.id)).size !== total) throw invalid();
  return {
    ...s,
    run: {
      ...s.run,
      issues,
      returned: issues.length,
      truncated: false,
      cursor: undefined,
      additionalCritical: 0,
    },
  };
}

export function focus({ run, issue }: Selection) {
  const f = run.priority?.focus;
  return f && f.issueId === issue?.id ? f : undefined;
}
export function title(i: DiagnosisIssue, project?: string) {
  const source = i.location?.source;
  const where = [
    project && source && isAbsolute(source) ? relative(project, source) : source,
    i.location?.line,
  ]
    .filter(Boolean)
    .join(':');
  const what = i.fact
    ? findingText(i.fact, i.rule)
    : i.verificationAction
      ? t('cli.diagnosis.verification', { action: i.verificationAction })
      : i.title;
  return [what, where].filter(Boolean).join(' · ');
}

export function evidence(s: Selection) {
  const { issue, run } = s;
  const f = focus(s);
  const d = run.details?.[0];
  if (!issue)
    return [
      run.total ||
      run.partial ||
      ['empty', 'unavailable'].includes(run.history.status) ||
      run.priority?.status === 'insufficient'
        ? t('cli.tui.unknown')
        : t('cli.tui.normal'),
    ];
  const advice = f ? priority(run) : [];
  const counts = f ?? issue;
  const counter = f ? f.counterexample : issue.counterexamples[0];
  const test = f ? verification(f) : d?.test;
  const protect =
    f?.protect &&
    (f.kind === 'detour' || f.kind === 'active_task' || f.kind === 'inactive_test' || f.kind === 'reviewed'
      ? t(('cli.diagnosis.priority.protect.' + f.kind) as 'cli.diagnosis.priority.protect.detour')
      : f.protect);
  const action = d?.steps.find((step) => step.id === (f?.step ?? d.evidence[0]));
  const current = f && [f.source, f.line].filter(Boolean).join(':');
  return [
    [
      issue.findingId ? t('cli.tui.file') : !f || f.verifyFirst ? t('cli.tui.lead') : t('cli.tui.trace'),
      t(('cli.diagnosis.' + issue.severity) as 'cli.diagnosis.high'),
    ].join(' · '),
    advice[0] || title(issue, run.environment?.project),
    !issue.findingId &&
      t('cli.tui.impact', {
        affected: counts.affected,
        base: counts.comparable ?? '?',
        unknown: counts.inconclusive,
      }),
    current && [t('cli.tui.file'), current, f?.quote].filter(Boolean).join(' · '),
    ...(action?.anchors
      ?.filter((a) => a.role === 'used')
      .map((a) => [t('cli.tui.used'), a.asset, a.location, a.version.slice(0, 12)].join(' · ')) ?? []),
    !action?.anchors?.some((a) => a.role === 'used') && t('cli.tui.loaded'),
    d &&
      [
        t('cli.tui.trace'),
        d.observation,
        action?.command ?? action?.action,
        action &&
          label(
            action.result === 'failure' ? 'failed' : action.result === 'success' ? 'passed' : action.result,
          ),
        d.execution.slice(0, 10),
      ]
        .filter(Boolean)
        .join(' · '),
    d && (counter ? [t('cli.tui.counter'), counter.slice(0, 10)].join(' · ') : t('cli.report.noCounter')),
    protect,
    test && [t('cli.tui.verify'), test].join(' · '),
    ...issue.gaps.slice(0, 2).map(evidenceLabel),
  ].filter((line): line is string => !!line);
}

export function coverage(s: Selection) {
  const { run, issue } = s;
  const { history } = run;
  const calls = history.tasks.reduce((n, row) => n + (row.calls ?? 0), 0);
  const known = history.tasks.reduce((n, row) => n + (row.knownResults ?? 0), 0);
  const others =
    run.additionalCritical +
    run.issues.filter((i) => i.id !== issue?.id && i.severity === 'high' && i.category !== 'signal').length;
  return [
    [
      s.archived && t('cli.tui.old'),
      s.ref,
      t(('cli.tui.' + history.status) as 'cli.tui.observed'),
      history.status !== 'not_requested' && t('cli.tui.tasks', { count: history.completed }),
      t('cli.tui.total', { count: run.total }),
    ]
      .filter(Boolean)
      .join(' · '),
    calls ? t('cli.tui.calls', { known, count: calls }) : '',
    others ? t('cli.tui.other', { count: others }) : '',
    run.partial ? t('cli.diagnosis.partial') : '',
    ...history.excluded.map((e) => evidenceLabel(e.reason) + ' × ' + e.count),
  ].filter(Boolean);
}

export function snapshot(ops: Operations, project: string, s: Selection) {
  const { run, issue } = s;
  const html = offlineReport(
    {
      kind: 'diagnosis',
      id: run.diagnosisId,
      diagnosis: run,
      selected: issue && { id: issue.id, lines: [title(issue), ...evidence(s)] },
    },
    ops.facts.digest(project),
  );
  return ops.saveSnapshot(project, html);
}
