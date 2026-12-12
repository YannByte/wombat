import { randomUUID } from 'node:crypto';
import { lstatSync } from 'node:fs';
import path from 'node:path';
import { CoreError, validateHarnessResult } from '@wombat/protocol';
import type { ExplorationResult, ExplorationRound } from '@wombat/protocol';
import { atomicWrite, dataRoot, digest, readRegular, withWorkspaceLock } from '../../infra/workspace-files.js';
import { object } from '../../infra/workspace-inventory.js';
import { alive, conflict, invalid, readEvaluation, validLease, type Lease, type TrialReference } from './records.js';
import { outsideProject } from './task-files.js';

export function sameTrial(left?: TrialReference, right?: TrialReference) {
  return left?.evaluationId === right?.evaluationId && left?.runId === right?.runId && left?.trialId === right?.trialId;
}

type Journal = { report: ExplorationResult; lease?: Lease };
const bad = () => new CoreError('INVALID_RECORD', 'Unsupported or damaged exploration record.');
const size = 2 * 1024 * 1024;

function read(file: string, baseline: TrialReference): Journal | undefined {
  if (!lstatSync(file, { throwIfNoEntry: false })) return;
  let value: unknown;
  try { value = JSON.parse(readRegular(file, size).text); } catch { throw bad(); }
  if (!object(value) || !object(value.journal) || digest(JSON.stringify(value.journal)) !== value.sha256 ||
      !validateHarnessResult(value.journal.report) || !object(value.journal.report) || value.journal.report.kind !== 'exploration' ||
      value.journal.report.outputVersion !== 1 ||
      (value.journal.report.status === 'running') !== (value.journal.lease !== undefined) ||
      (value.journal.lease !== undefined && !validLease(value.journal.lease))) throw bad();
  const journal = value.journal as Journal;
  if (!sameTrial(journal.report.baseline, baseline)) throw bad();
  return journal;
}

function write(file: string, journal: Journal) {
  const json = JSON.stringify({ journal, sha256: digest(JSON.stringify(journal)) });
  if (Buffer.byteLength(json) > size) throw new CoreError('RESOURCE_LIMIT', 'Exploration exceeds the storage limit.');
  atomicWrite(file, json, 0o600);
}

export function openExploration(baseline: TrialReference,
  request?: Pick<ExplorationRound, 'requestId' | 'reason' | 'startFrom'>) {
  const record = readEvaluation(baseline.evaluationId);
  const budget = record.plan.exploration;
  const run = record.runs.find(item => item.runId === baseline.runId);
  if (!budget || record.plan.mode !== 'baseline' || run?.status !== 'completed' || !sameTrial(run.baseline, baseline)) {
    throw invalid('Select a completed baseline with a frozen exploration budget.');
  }
  outsideProject(record.plan.project);
  const file = path.join(dataRoot('explorations-v1'), digest(JSON.stringify([baseline.evaluationId, baseline.runId])) + '.json');
  return withWorkspaceLock(file, () => {
    const journal = read(file, baseline);
    const report: ExplorationResult = journal?.report ?? {
      kind: 'exploration', outputVersion: 1, baseline, budget, status: 'ready', rounds: [], recommended: [],
      sessions: run.trials.reduce((count, trial) => count + 1 + (trial.attempts?.length ?? 0), 0), elapsedMs: run.elapsedMs,
    };
    const owner = journal?.lease;
    if (owner && (Date.now() >= owner.expires || !alive(owner.pid))) {
      const interrupted = report.rounds.at(-1);
      if (!interrupted) throw bad();
      const expired = Date.now() >= owner.expires;
      report.elapsedMs = owner.previousElapsed + Math.max(0, Math.min(Date.now(), owner.expires) - owner.start);
      const reason = expired ? 'EXPLORATION_EXPIRED' : 'EXPLORATION_WORKER_LOST';
      interrupted.gaps.push(reason);
      // Preserve every checkpoint and charge the interrupted round. Only a fresh request can spend more budget.
      report.status = expired || report.rounds.length >= budget.maxRounds || report.sessions >= budget.maxSessions
        ? 'stopped' : 'ready';
      report.reason = reason;
      write(file, { report });
    }
    if (!request) return { report };
    const prior = report.rounds.find(round => round.requestId === request.requestId);
    if (prior) {
      if (prior.reason !== request.reason || !sameTrial(prior.startFrom, request.startFrom)) throw conflict('Request ID already used.');
      return { report };
    }
    if (report.status !== 'ready' || report.rounds.length >= budget.maxRounds || report.sessions >= budget.maxSessions ||
        report.elapsedMs >= budget.timeoutMs) throw conflict('The exploration is active or its budget has ended.');
    // A lost worker may have left a round with no verified candidate to build on.
    const previous = report.rounds.filter(round => round.candidates.some(item => item.eligible)).at(-1);
    const parent = previous?.candidates.find(item => item.eligible && sameTrial(item.verification, request.startFrom));
    if (!request.requestId.trim() || (previous ? !parent || !request.reason?.trim() : request.startFrom || request.reason)) {
      throw invalid('Start subsequent rounds from an eligible trial in the last round and give a reason.');
    }
    const round: ExplorationRound = { requestId: request.requestId, reason: request.reason, startFrom: request.startFrom,
      attempts: [], candidates: [], gaps: [] };
    report.status = 'running';
    delete report.reason;
    report.rounds.push(round);
    const start = Date.now(), elapsed = report.elapsedMs;
    const expires = start + budget.timeoutMs - elapsed;
    const lease = { id: randomUUID(), pid: process.pid, start, previousElapsed: elapsed, expires };
    write(file, { report, lease });
    let closed = false;
    const checkpoint = () => withWorkspaceLock(file, () => {
      if (closed) return;
      const active = read(file, baseline);
      if (active?.lease?.id !== lease.id || active.report.status !== 'running' ||
          active.report.rounds.at(-1)?.requestId !== request.requestId) throw conflict('Exploration ownership changed.');
      report.elapsedMs = elapsed + Math.max(0, Date.now() - start);
      if (Date.now() >= expires) {
        report.status = 'stopped';
        report.reason = 'EXPLORATION_EXPIRED';
      }
      write(file, report.status === 'running' ? { report, lease } : { report });
      closed = report.status !== 'running';
    }, true);
    return { report, work: { record, round, parent, checkpoint, expires } };
  }, true);
}
