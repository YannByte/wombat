import {originals,revisions,type Choice} from './batch-context.js';
import {explorationId} from './identity.js';
import {selectDelivery,trialRef} from './selection.js';
import { isExplorationResult } from '@wombat/protocol/records';
import {readImprovement} from './improvement-plan.js';
import {stampExploration} from './run-state.js';
import type {ImprovementStorage} from '../storage.js';
import type { EvaluationEvidence } from '../service.js';
import { note, fingerprint, digest, elapsed, interruptedElapsed, renew, stopRequested, type Lease, type RecordStore, validLease } from '@wombat/runtime';
import { CoreError, type ExplorationResult, type ExplorationBatch } from '@wombat/protocol/contracts';
import { object } from '@wombat/workspace';
import { sameAssessment } from '@wombat/evaluation';
import { allocations, settleBranch } from '../batch.js';

type TrialReference=ExplorationResult['baseline'];
const conflict=(message:string)=>new CoreError('CHANGE_CONFLICT',message);
const invalid=(message:string)=>new CoreError('INVALID_ARGUMENT',message);

export type ExplorationApproval = {id:string;version:number;current:TrialReference;sessions:number};
export type RevisionIntent={
  attemptId:string;
  seal:string;
  suggestion:Pick<Choice,'evidence'|'citations'> & {content:string};
};
export type AdviceJournal=Record<string,{input:string;value:unknown;seal:string}>;
type Journal = { advice?:AdviceJournal; report: ExplorationResult; lease?: Lease; approval?: ExplorationApproval; pending?:RevisionIntent };
type Dispatch = {version:number;assembly?:string;resume?:string;handoffId?:string;approval?:ExplorationApproval};
const bad = () => new CoreError('INVALID_RECORD', 'Unsupported or damaged exploration record.');
const size = 2 * 1024 * 1024;

function read(value:unknown,baseline:TrialReference):Journal|undefined {
  if (value===undefined) return;
  if (!object(value) || !isExplorationResult(value.report) || value.report.kind!=='exploration' ||
      value.report.outputVersion!==4 || (value.report.status==='running')!==(value.lease!==undefined) ||
      value.lease!==undefined && !validLease(value.lease) || !sameAssessment(value.report.baseline,baseline)) throw bad();
  if (value.advice!==undefined && (!object(value.advice) || Object.entries(value.advice).some(([key,row])=>
      !object(row) || typeof row.input!=='string' || fingerprint([key,row.input,row.value])!==row.seal))) throw bad();
  if (value.pending!==undefined) {
    const pending=value.pending;
    if (!object(pending) || typeof pending.attemptId!=='string' || !/^[a-f0-9-]{36}$/.test(pending.attemptId) ||
        !object(pending.suggestion) || !note(pending.suggestion.evidence) ||
        typeof pending.suggestion.content!=='string' || !pending.suggestion.content.trim()) throw bad();
    const batch=value.report.batches.at(-1);
    const decision=batch?.attempts.at(-1);
    const {seal,...intent}=pending;
    if (decision?.kind!=='pending' || decision.attemptId!==pending.attemptId || batch?.completed ||
        seal!==fingerprint([baseline,decision,intent])) throw bad();
  }
  return value as Journal;
}

// Project the method's checkpoint into the common read-only view. An
// unsuccessful proposal still has an identity. A baseline is never an attempt.
export function attemptsOf(report:ExplorationResult):readonly import('../improver.js').Attempt[] {
  const seen=new Set<string>();
  return report.batches.flatMap(batch=>batch.attempts.map(item=>{
    const {attemptId,role,metadata,parents}=item;
    if (seen.has(attemptId) || item.kind==='pending' && batch.completed) throw bad();
    seen.add(attemptId);
    const control=item.kind==='original'?item.control:undefined;
    return {attemptId,role,metadata,parents,rechecks:'revision' in item?item.rechecks:undefined,
      revision:'revision' in item?{changeId:item.changeId,revision:item.revision}:undefined,
      evidence:'revision' in item?item.probe??item.verification:control?.trial,
      reason:control?.reason??item.reason};
  }));
}

export function permittedTrials(report:ExplorationResult,roles:readonly string[]) {
  const trials=attemptsOf(report).flatMap(a=>roles.includes(a.role) && a.evidence?[a.evidence]:[]);
  return [...new Map(trials.map(t=>[t.trialId,trialRef(t)])).values()];
}

export function openExploration(transaction: ImprovementStorage, evaluation: EvaluationEvidence, baseline: TrialReference,
  request?: Pick<ExplorationBatch, 'requestId'>, dispatch?:Dispatch,stopSegment?:string) {
  const {plan,sessions,elapsedMs}=evaluation.baselineUsage(baseline);
  const {budget,method,methodRevision,deliveryRoles,assemblySha256}=readImprovement(transaction,plan);
  const workspace=transaction.files.open(plan.project);
  const id=explorationId(plan.project,{baseline});
  // Read children outside the parent write transaction. Reconcile only if
  // the orphan snapshot is still current when the transaction starts.
  const snapshot=transaction(workspace,db=>db.read('exploration',id));
  const previous=read(snapshot?.value,baseline);
  if (previous) {
    const {report}=previous;
    const history=attemptsOf(report);
    const registered=new Set(history.flatMap(a=>a.revision?[a.attemptId]:[]));
    const nominated=new Set(report.nominations);
    if (!!report.decision!==!!report.nominations ||
        report.decision==='no_change' && nominated.size ||
        report.nominations?.some(id=>!registered.has(id)) ||
        report.decision==='verify' && (!report.final?.attemptId || !nominated.has(report.final.attemptId)) ||
        (report.pendingSelection || report.selection) && report.decision!=='select') throw bad();
    if (!deliveryRoles.length && (report.pendingSelection || report.selection) ||
        deliveryRoles.length && report.final?.attemptId && !report.selection ||
        report.final?.attemptId && !report.batches.flatMap(revisions).some(c=>c.attemptId===report.final?.attemptId))
      throw bad();
  }
  if (previous?.report.pendingSelection) {
    const {pool}=previous.report.pendingSelection;
    const permitted=permittedTrials(previous.report,deliveryRoles);
    if (previous.report.selection || pool.length!==permitted.length || new Set(pool.map(t=>t.trialId)).size!==pool.length ||
        pool.some(ref=>!permitted.some(t=>fingerprint(t)===fingerprint(ref)))) throw bad();
  }
  if (previous?.report.selection) {
    const {pool,excluded}=previous.report.selection;
    const refs=[...pool,...excluded.map(row=>row.trial)];
    const permitted=permittedTrials(previous.report,deliveryRoles);
    if (refs.length!==permitted.length || new Set(refs.map(r=>r.trialId)).size!==refs.length || refs.some(ref=>!permitted.some(t=>fingerprint(t)===fingerprint(ref)))) throw bad();
    const record=evaluation.readDeliveryComparison(plan.project,baseline,refs);
    if (fingerprint(selectDelivery(previous.report,record))!==fingerprint(previous.report.selection)) throw bad();
  }
  const controls=(report:ExplorationResult)=>[...report.controls??[],
    ...report.batches.flatMap(r=>originals(r).flatMap(d=>d.control?[d.control]:[])??[])];
  const charges=new Map<string,number>();
  if (previous?.lease && !transaction.leases.live(plan.project,previous.lease)) {
    for (const c of controls(previous.report)) if (!c.allocation.closed)
      charges.set(c.evaluationId,evaluation.childSessions(c.evaluationId,{project:plan.project,parentRunId:baseline.runId,control:true}));
    for (const choice of previous.report.batches.flatMap(revisions)) {
      const expected={project:plan.project,parentRunId:baseline.runId,changeId:choice.changeId,revision:choice.revision};
      for (const sample of choice.samples??[]) {
        if (!sample.allocation.closed)
          charges.set(sample.evaluationId,evaluation.childSessions(sample.evaluationId,{...expected,caseId:sample.caseId}));
      }
      if (choice.evaluationId && choice.allocation && !choice.allocation.closed)
        charges.set(choice.attemptId,evaluation.childSessions(choice.evaluationId,{...expected,baseline}));
    }
  }
  return transaction(workspace,db=>{
    const row=db.read('exploration',id);
    const journal=read(row?.value,baseline);
    let version=row?.version??0;
    const write=(store:RecordStore,next:Journal)=>{
      stampExploration(plan,next.report);
      if (!isExplorationResult(next.report)) throw bad();
      if (Buffer.byteLength(JSON.stringify(next))>size) throw new CoreError('RESOURCE_LIMIT','Exploration exceeds the storage limit.');
      version=store.save('exploration',id,next,version);
    };
    const report: ExplorationResult = journal?.report ?? {
      kind: 'exploration', outputVersion: 4, explorationId:id,method,methodRevision,lessons:plan.lessons??[],completedSteps:0,baseline, budget, status: 'ready', batches: [],
      sessions, elapsedMs,
    };
    if (journal && (journal.report.method!==method || journal.report.methodRevision!==methodRevision ||
        fingerprint(journal.report.lessons)!==fingerprint(plan.lessons??[]) || journal.report.assemblySha256!==assemblySha256 ||
        fingerprint(journal.report.budget)!==fingerprint(budget))) throw bad();
    const owner = journal?.lease;
    if (owner && !transaction.leases.live(plan.project,owner)) {
      const interrupted = report.batches.at(-1);
      if (!interrupted) throw bad();
      report.elapsedMs=interruptedElapsed(owner);
      const expired=report.elapsedMs>=budget.timeoutMs;
      const stopped=stopRequested(db,report.segmentId);
      for (const c of controls(report)) if (!c.allocation.closed) {
        const spent=charges.get(c.evaluationId);
        if (snapshot?.version!==version || spent===undefined) throw conflict('Recheck the interrupted control.');
        settleBranch(report,c,spent,expired||stopped);
      }
      for (const choice of report.batches.flatMap(revisions)) {
        for (const sample of choice.samples??[]) {
          if (sample.allocation.closed) continue;
          const spent=charges.get(sample.evaluationId);
          if (snapshot?.version!==version || spent===undefined) throw conflict('Recheck the interrupted validation.');
          settleBranch(report,sample,spent,expired||stopped);
        }
        if (!choice.allocation || choice.allocation.closed) continue;
        const spent=charges.get(choice.attemptId);
        if (snapshot?.version!==version || spent===undefined) throw conflict('Recheck the interrupted exploration.');
        settleBranch(report,choice,spent,expired||stopped);
      }
      const reason = expired ? 'EXPLORATION_EXPIRED' : 'EXPLORATION_WORKER_LOST';
      if (!interrupted.gaps.includes(reason)) interrupted.gaps.push(reason);
      // Taking over a lost lease never dispatches work. Even the last authorized
      // round can have already-paid results waiting to be selected.
      report.status = expired||stopped ? 'stopped' : 'paused';
      report.reason = stopped?'STOPPED':reason;
      write(db, { report, approval:journal?.approval, pending:journal?.pending, advice:journal?.advice });
    }
    if (stopSegment && stopSegment===report.segmentId && report.status!=='running' && report.status!=='stopped') {
      report.status='stopped';
      report.reason='STOPPED';
      delete report.handoff;
      for (const grant of allocations(report)) grant.closed=true;
      write(db,{report,approval:journal?.approval});
    }
    if (!request) return { report, version, approval:journal?.approval };
    if (dispatch && dispatch.version!==version) throw conflict('The exploration changed after review.');
    if (dispatch?.handoffId && (report.status!=='awaiting_proposal'||dispatch.handoffId!==report.handoff?.handoffId))
      throw conflict('The pending advice changed.');
    if (dispatch?.resume && (report.status!=='paused'||dispatch.resume!==report.segmentId))
      throw conflict('The selected pause has changed.');
    // Automatic repairs share their caller's request. Only the last round can
    // have a suspended role, and replaying the request must never start over.
    const prior = report.batches.filter(round => round.requestId === request.requestId).at(-1);
    if (prior) {
      if ((!dispatch?.resume && !dispatch?.handoffId && report.status !== 'awaiting_review') || report.batches.at(-1)!==prior) return { report };
    }
    if (!prior && (report.status !== 'ready' || report.batches.length>0 || report.sessions >= budget.maxSessions ||
        report.elapsedMs >= budget.timeoutMs)) throw conflict('The exploration is active or its budget has ended.');
    if (!request.requestId.trim())
      throw invalid('A request ID is required.');
    if (report.assemblySha256 && report.assemblySha256!==dispatch?.assembly) throw conflict('The exploration bindings changed.');
    const round: ExplorationBatch = prior ?? { requestId: request.requestId,
      calls: [], attempts: [], gaps: [] };
    report.status = 'running';
    delete report.handoff;
    delete report.reason;
    if (!prior) {
      delete report.selection;
      report.batches.push(round);
    }
    const lease=transaction.leases.acquire(plan.project,report.elapsedMs,budget.timeoutMs);
    report.segmentId=digest(lease.id);
    report.assemblySha256=dispatch?.assembly;
    const approval=dispatch?.approval;
    const registration={pending:journal?.pending,advice:journal?.advice??{}};
    try {write(db,{report,lease,approval,...registration});}
    catch (error) {transaction.leases.release(lease);throw error;}
    let closed = false;
    const checkpoint = () => transaction(workspace,db=>{
      if (closed) return;
      const active=read(db.read('exploration',id)?.value,baseline);
      if (active?.lease?.id !== lease.id || !transaction.leases.live(plan.project,active.lease) || !renew(lease) || active.report.status !== 'running' ||
          active.report.batches.at(-1)?.requestId !== request.requestId) throw conflict('Exploration ownership changed.');
      report.elapsedMs=elapsed(lease);
      if (report.elapsedMs>=budget.timeoutMs) {
        report.status = 'stopped';
        report.reason = 'EXPLORATION_EXPIRED';
      }
      write(db, {report,approval,...registration,lease:report.status==='running'?lease:undefined});
      closed = report.status !== 'running';
    });
    return { report, work: { round, registration, checkpoint, remaining:()=>budget.timeoutMs-elapsed(lease),close:()=>transaction.leases.release(lease) } };
  });
}
