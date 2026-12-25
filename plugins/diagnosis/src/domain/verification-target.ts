import type { DiagnosisIssue, DiagnosisResult } from '../contracts.js';

export type DiagnosisSelection = { run: DiagnosisResult; issue?: DiagnosisIssue; archived: boolean };
export function selectedFocus({ run, issue }: DiagnosisSelection) {
  const f = run.priority?.focus;
  return f && f.issueId === issue?.id ? f : undefined;
}

// A recoverable detour may justify a baseline. The current manifest and
// original goal must both be known before looking for an equivalent Case.
export function verificationTarget(s: DiagnosisSelection) {
  const { issue, run } = s;
  if (!issue || s.archived) return { kind: 'lead' } as const;
  if (issue.findingId) {
    if (!issue.repairable)
      return {
        kind: issue.fact?.target === 'package' && issue.fact.state === 'missing' ? 'absent' : 'manual',
      } as const;
    return {
      kind: 'rule',
      finding: { checkId: run.checkId, findingId: issue.findingId },
      source: issue.location?.source,
    } as const;
  }
  const f = selectedFocus(s);
  const d = run.details?.[0];
  if (!f || !d || d.id !== f.detailId || !f.source || !f.expectedChange) return { kind: 'lead' } as const;
  const goal = run.history.tasks.find((task) => task.execution === d.execution)?.description;
  if (!goal || run.history.agent !== 'codex' || run.history.status !== 'observed' || run.partial)
    return { kind: 'missing' } as const;
  if (f.kind !== 'detour' || !f.alternative || !f.recovery) return { kind: 'missing' } as const;
  const recovery = d.steps.find((step) => step.id === f.recovery);
  if (recovery?.result !== 'success' || recovery.action !== f.alternative)
    return { kind: 'missing' } as const;
  const manifest = d.leads?.find((l) => l.relation === 'entry' && l.source === 'package.json');
  if (!manifest?.version) return { kind: 'missing' } as const;
  return {
    kind: 'entry',
    source: f.source,
    version: f.version,
    goal,
    manifest: manifest.version,
    entry: f.alternative,
    expectedChange: f.expectedChange,
  } as const;
}
