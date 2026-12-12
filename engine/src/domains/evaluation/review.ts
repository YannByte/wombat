import { randomInt } from 'node:crypto';
import path from 'node:path';
import type { EvaluationCriterionResult, EvaluationRun, EvaluationTrial } from '@wombat/protocol';
import { atomicWrite, dataRoot, digest } from '../../infra/workspace-files.js';
import { advise, exact, note, type RoleContext } from './roles.js';
import { reviewText } from './task-files.js';
import type { EvaluationRecord } from './records.js';

export async function grade(context: RoleContext, { plan, request }: EvaluationRecord, trial: EvaluationTrial) {
  const checks = plan.criteria.flatMap(item => {
    if (item.kind !== 'content') return [];
    const result = trial.criteria.find(row => row.criterionId === item.id);
    if (!result || result.status !== 'unconfirmed') return [];
    const text = reviewText(trial.trialId, trial.artifacts, item.path);
    if (!text) {
      result.reason = 'No complete, changed UTF-8 text within the content review limit.';
      return [];
    }
    return [{ id: item.id, rubric: item.rubric, text }];
  });
  if (!checks.length) return;
  const attempts = trial.attempts ??= [];
  const supported = new Map<string, EvaluationCriterionResult>();
  await advise(context, attempts, 'grader', { task: request.prompt, checks },
    'Return an array in checks order. Each item must have exactly id, status (pass, fail or unconfirmed), quote (one exact nonempty line excerpt from that text), reason and gap (null or a weakness for future review). Strings up to 512 characters. Do not infer tool events.',
    value => {
      if (!Array.isArray(value) || value.length !== checks.length) return;
      let complete = true;
      for (const [index, check] of checks.entries()) {
        const row: unknown = value[index];
        if (!exact(row, ['id','status','quote','reason','gap']) || row.id !== check.id ||
            !note(row.reason) || !note(row.quote) || !check.text.includes(row.quote) ||
            (row.gap !== null && !note(row.gap)) ||
            (row.status !== 'pass' && row.status !== 'fail' && row.status !== 'unconfirmed')) {
          complete = false;
          continue;
        }
        if (!supported.has(check.id)) supported.set(check.id, { criterionId: check.id, status: row.status, evidence: 'content', reason: row.reason,
          quote: row.quote, ...(row.gap ? { gap: row.gap } : {}) });
      }
      return complete ? true : undefined;
    });
  for (const check of checks) {
    const row = trial.criteria.find(item => item.criterionId === check.id)!;
    const accepted = supported.get(check.id);
    if (accepted) Object.assign(row, accepted);
    else row.reason = attempts.at(-1)?.reason ?? 'GRADING_UNAVAILABLE';
  }
}

type BlindReview = NonNullable<EvaluationRun['blind']>;
type Judgment = Omit<BlindReview['results'][number], 'favored'>;

// Only plain, unlabeled text is eligible. Do not try to scrub a document with known identifying material.
function anonymous(text: string, record: EvaluationRecord): boolean {
  const { plan } = record;
  const markers = [plan.project, plan.target, plan.revision, plan.changeId, plan.evaluationId, plan.blind?.path];
  const normalized = text.normalize('NFKC').toLowerCase();
  return !markers.some(marker => marker && normalized.includes(marker.toLowerCase())) &&
    !/(?:baseline|candidate|invariant|domain-specific|proposer|composer|grader|trialid|revision|author|基线|候选|组合版|提案|作者|版本|[\\/]|@|<!--|^---|\b[a-f0-9]{16,}\b|[\u200b-\u200f\u202a-\u202e\u2066-\u2069])/imu.test(normalized);
}

export async function blindReview(context: RoleContext, record: EvaluationRecord, run: EvaluationRun,
  base: EvaluationTrial, candidate: EvaluationTrial): Promise<BlindReview> {
  const { path: name, dimensions } = record.plan.blind!;
  const first = reviewText(base.trialId, base.artifacts, name);
  const second = reviewText(candidate.trialId, candidate.artifacts, name);
  if (!first || !second || ![first, second, record.request.prompt, ...dimensions].every(text => anonymous(text, record))) {
    return { gap: 'ANONYMITY_UNAVAILABLE', results: [] };
  }
  const swap = randomInt(2) === 1;
  const A = swap ? second : first, B = swap ? first : second;
  const attempts = run.attempts ??= [];
  const judgments = await advise(context, attempts, 'comparator', { task: record.request.prompt, dimensions, A, B },
    'Return an array in dimensions order. Each item must contain only dimension, preference (A, B or tie), reason, quoteA and quoteB (exact single-line excerpts of A and B respectively). Strings up to 512 characters.',
    value => {
      if (!Array.isArray(value) || value.length !== dimensions.length) return;
      const rows: Judgment[] = [];
      for (const [index, dimension] of dimensions.entries()) {
        const item: unknown = value[index];
        if (!exact(item, ['dimension','preference','reason','quoteA','quoteB']) || item.dimension !== dimension ||
            !note(item.reason) || !note(item.quoteA) || !A.includes(item.quoteA) || !note(item.quoteB) || !B.includes(item.quoteB) ||
            (item.preference !== 'A' && item.preference !== 'B' && item.preference !== 'tie')) return;
        rows.push({ dimension, preference: item.preference, reason: item.reason, quoteA: item.quoteA, quoteB: item.quoteB });
      }
      return rows;
    });
  if (!judgments) return { gap: attempts.at(-1)?.reason ?? 'COMPARISON_UNAVAILABLE', results: [] };
  const sealed = JSON.stringify({ version: 1, attempt: attempts.at(-1), judgments });
  const seal = digest(sealed);
  atomicWrite(path.join(dataRoot('blind-reviews-v1'), seal + '.json'), sealed, 0o600);
  return { seal, results: judgments.map(item => ({
    ...item, favored: item.preference === 'tie' ? 'tie' : (item.preference === 'A') === swap ? 'candidate' : 'baseline',
  })) };
}
