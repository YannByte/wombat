import type {EvaluationFiles} from '../storage.js';
import type {EvaluationStorage} from '../storage.js';
import { type WorkspaceService, type StaticWorkspaceHost, validateCriterion } from '@wombat/workspace';
import { reviewer } from './model-settings.js';
import { digest, recordOperation as operation, type Authorize, type StepWindow } from '@wombat/runtime';
import { CoreError, type EvaluationPlan, type EvaluationTrial } from '@wombat/protocol/contracts';
import { assessedTrial } from './assessment.js';
import {bindReadSession,settings,type SessionBinder,type SessionBinding,type ReadProvider} from '@wombat/runtime';
import { artifactsIntact, collectInputs, inputIdentities, outsideProject, safeCandidate, safeFile, snapshotDigest } from './task-files.js';
import { overlay, fingerprints, verifiedOverlay } from './overlay.js';
import {note} from '@wombat/runtime';
import { conflict, invalid, readEvaluation, replan, result, saveEvaluation, storedPlan, type CandidateSnapshot, type EvaluationRecord, type PlanRequest } from './records.js';

type InspectionBinding=NonNullable<EvaluationPlan['inspection']>;
type InspectionEvidence=Readonly<{
  project:string; host:EvaluationPlan['host']; hostVersion?:string;
  candidate?:{changeId:string;revision:string};
  binding:InspectionBinding;
}>;

function prerequisite(request:PlanRequest,project:string,proof?:InspectionEvidence):InspectionBinding|undefined {
  if (!request.inspection) return;
  const candidate=request.mode==='baseline'?undefined:request;
  if (!proof || project!==proof.project || request.host!==proof.host || request.effectiveScope==='workspace+user' ||
      candidate?.changeId!==proof.candidate?.changeId || candidate?.revision!==proof.candidate?.revision ||
      proof.binding.reference.checkId!==request.inspection.checkId ||
      JSON.stringify(proof.binding.reference.rules)!==JSON.stringify(request.inspection.rules) ||
      proof.binding.revisions.length!==request.inspection.rules.length ||
      proof.binding.revisions.some(({rule,revision},index)=>!revision || rule!==request.inspection!.rules[index]))
    throw conflict('The inspection does not cover this evaluation target, host or scope.');
  return proof.binding;
}

export type EvaluationOptions={
  inspectionProof?:InspectionEvidence;
  step?:StepWindow;
  contextSha256?:string;
  timeLimitMs?:number;
  reviews?:EvaluationPlan['reviews'];
  sessionAllowance?:number;
  checkCancellation?():boolean|void;
  parentRun?: EvaluationPlan['parentRun'];
  reserveSession?(): void;
  reviewerModel?:string;
  fixture?:{caseId:string;revision:string;inputs:EvaluationPlan["inputs"]};
  edit?: { before: string | null; after: string };
};

export type EvaluationPorts = EvaluationOptions & {

  probe: import('@wombat/runtime').Probe;
  assets: WorkspaceService['assets'];
  staticHost:StaticWorkspaceHost;
  execute:import('../ports/executor.js').Executor['execute'];
  evaluator:import('../ports/evaluator.js').Evaluator;
  candidate(changeId: string, revision: string): CandidateSnapshot;
  authorize?:Authorize;

  assemblySha256?:string;

  plannedAssembly?(needs:{content:boolean;blind:boolean;task:boolean;skill:boolean;lessons?:boolean}):string;
  scoring?(content:boolean,host:EvaluationPlan['host']):string;

  lessons:import('@wombat/workspace').LessonResolver;

  role(host:EvaluationPlan['host']):ReadProvider|undefined;
  host(host: EvaluationPlan['host']): SessionBinder | undefined;
};

function snapshot(request: PlanRequest, ports: EvaluationPorts) {
  return request.mode === 'baseline' ? ports.assets.baselineSnapshot(request.project, request.target) : ports.candidate(request.changeId, request.revision);
}

export function baselineKey(plan: EvaluationPlan, includeLessons = true): string {
  return digest(JSON.stringify([plan.project, plan.snapshotSha256, plan.promptSha256, plan.assemblySha256,
    plan.effort,plan.reviewerBinding ? [plan.reviewerHost??plan.host,plan.reviewerBinding,reviewer(plan)] : null,plan.effectiveScope ?? 'workspace',plan.userFiles ?? [],plan.taskKey, includeLessons ? plan.lessons?.map(item => [item.lessonId, item.revision]) : null,
    plan.host, plan.hostVersion, plan.isolation, plan.model, plan.trialTimeoutMs, plan.blind?.path, plan.blind?.dimensions,
    plan.criteria.map(item => item.kind === 'command' ? [item.id, item.kind, item.purpose, item.command] :
      [item.id, item.kind, item.purpose, item.path, item.kind === 'content' ? item.rubric : item.expectedSha256])]));
}

export function referencedBaseline(transaction: EvaluationStorage, plan: EvaluationPlan): EvaluationTrial | undefined {
  const ref = plan.baseline;
  if (!ref) return undefined;
  const previous = readEvaluation(transaction, ref.evaluationId);
  const run = previous.runs.find(item => item.runId === ref.runId);
  const trial = run?.trials.find(item => item.trialId === ref.trialId);
  const spec = previous.plan.specs.find(item => item.specId === trial?.specId);
  const latest = run?.trials.filter(item => item.specId === spec?.specId).at(-1);
  if (baselineKey(plan) !== baselineKey(previous.plan) ||
      (JSON.stringify(plan.source) !== JSON.stringify(previous.plan.source)) ||
      (run?.status === 'running' || run?.status === 'awaiting_review') || !trial || latest !== trial ||
      spec?.variant !== 'baseline' || trial.status !== 'completed' || !artifactsIntact(transaction.files, trial)) {
    throw conflict('The referenced baseline no longer matches the plan or its evidence cannot be verified. Create a new evaluation plan.');
  }
  if (!run) throw replan();
  return assessedTrial(transaction, previous.plan,run,trial,ref);
}

async function bind(probe:EvaluationPorts['probe'],host: SessionBinder, plan:Pick<EvaluationPlan,'model'|'effort'|'speed'>, signal?: AbortSignal): Promise<SessionBinding> {
  const deadline = AbortSignal.timeout(15000);
  const profile=settings(plan);
  return probe((home, workspace) => host.bind(home, workspace, plan.model, signal ? AbortSignal.any([deadline, signal]) : deadline,profile));
}

export async function createPlan(transaction: EvaluationStorage, request: PlanRequest, ports: EvaluationPorts, signal?: AbortSignal) {
  if (!request.prompt.trim() || !request.model.trim() || /[\x00-\x1f\x7f]/.test(request.model)) {
    throw invalid('Supply a task prompt and a fixed host model.');
  }
  if (request.reviewerModel!==undefined && (!note(request.reviewerModel)||ports.reviewerModel && ports.reviewerModel!==request.reviewerModel))
    throw invalid('Choose a fixed reviewer model.');
  const candidate = snapshot(request, ports);
  outsideProject(transaction.files, candidate.project);
  const inspection=prerequisite(request,candidate.project,ports.inspectionProof);
  const op=operation(ports.parentRun?'child.plan':'evaluation.plan',request.operationId,{
    request,parent:ports.parentRun,fixture:ports.fixture?.revision,reviewer:ports.reviewerModel,edit:ports.edit,
    assembly:ports.assemblySha256,context:ports.contextSha256,
  });
  const prior=op && storedPlan(transaction, candidate.project,op);
  if (prior) return result(prior);
  const target = safeCandidate(candidate);
  const { lessons, taskKey } = request;
  const edit = ports.edit ?? (request.mode === 'baseline' ? undefined :
    { before: candidate.baseline, after: candidate.candidate });
  const { criteria, uses } = ports.lessons({ project: candidate.project, target, host: request.host,
    lessons, taskKey, criteria: request.criteria }, !!ports.edit, edit);
  const seen = new Set<string>();
  const artifacts = new Set<string>();
  for (const item of criteria) {
    validateCriterion(item, target);
    for (const file of candidate.additionalFiles??[]) validateCriterion(item,file.path);
    if (seen.has(item.id)) throw invalid('Criterion identifiers must be unique.');
    seen.add(item.id);
    if (item.kind !== 'command') artifacts.add(item.path);
  }
  if (request.blind && (!artifacts.has(request.blind.path) || request.mode === 'candidate' ||
      request.blind.dimensions.some(value => !value.trim()))) throw invalid('Blind comparison requires a selected artifact and quality dimensions.');
  if (artifacts.size > 4) {
    throw invalid('Select up to four artifact paths outside the candidate target.');
  }
  const effectiveScope = request.effectiveScope ?? 'workspace';
  const supported=!request.userFiles?.length || ports.staticHost.supportsOverlay(request.host);
  const userFiles = supported?fingerprints(overlay(transaction.files, ports.staticHost,request.host,effectiveScope, request.userFiles)):[];
  const files = collectInputs(transaction.files, candidate, request.files ?? [],ports.fixture,ports.staticHost.directories(request.host));
  const inputs = inputIdentities(files);
  if (ports.parentRun && !ports.fixture) {
    const approved=new Set(request.files);
    if (request.mode!=='baseline' && request.baseline) for (const input of readEvaluation(transaction,request.baseline.evaluationId).plan.inputs) approved.add(input.path);
    if (inputs.some(input=>!approved.has(input.path))) throw invalid('A child trial requires additional materials.');
  }
  const source = ports.assets.sourceIdentity(request, candidate.project);
  const canonical = (name: string) => name.normalize('NFC').toLowerCase();
  if (source && (canonical(source.path) === canonical(target) || candidate.additionalFiles?.some(f=>canonical(f.path)===canonical(source.path)) || inputs.some(input => canonical(input.path) === canonical(source.path)))) {
    throw invalid('Keep the correction source outside the executor snapshot.');
  }
  const mode = request.mode ?? 'compare';
  const baseline = request.mode === 'baseline' ? undefined : request.baseline;
  if (mode === 'candidate' && baseline) throw invalid('A reused baseline requires comparison mode.');
  const specs: EvaluationPlan['specs'] = [
    ...(mode !== 'candidate' && !baseline ? [{ specId: 'baseline', variant: 'baseline' as const }] : []),
    ...(request.mode === 'baseline' ? [] : [{ specId: 'candidate', variant: 'candidate' as const, revision: request.revision }]),
  ];
  const trialTimeoutMs = request.trialTimeoutMs ?? 30000;
  const runTimeoutMs = Math.min(ports.timeLimitMs??Infinity, request.runTimeoutMs ?? Math.min(300000, trialTimeoutMs * (specs.length * (criteria.some(item => item.kind === 'content') ? 3 : 1) + (request.blind ? 2 : 1))));
  const maxAttempts = request.maxAttempts ?? specs.length * 2;
  const maxSessions=request.maxSessions??
    maxAttempts*(criteria.some(item=>item.kind==='content')?5:1)+(request.blind?2:0);
  if (maxSessions<specs.length)
    throw invalid('The session budget must cover the trials.');
  if (maxAttempts < specs.length || runTimeoutMs < trialTimeoutMs || runTimeoutMs > 300000) {
    throw invalid('The evaluation budget cannot start all planned trials.');
  }

  const content=criteria.some(c=>c.kind==='content');
  const reviews={content:content||!!ports.reviews?.content,blind:!!request.blind||!!ports.reviews?.blind};
  const host = ports.host(request.host);
  let binding: SessionBinding | undefined;
  let reviewerBinding:string|undefined;
  let capabilityGap: string | undefined;
  if ((reviews.content || reviews.blind) && !ports.role(request.reviewerHost??request.host)) capabilityGap='ISOLATED_EXECUTION_UNAVAILABLE';
  else if (!supported) capabilityGap = 'OVERLAY_UNAVAILABLE';
  else if (!host) capabilityGap = 'ISOLATED_EXECUTION_UNAVAILABLE';
  else if (!ports.staticHost.matchesLayout(request.host,target) || candidate.additionalFiles?.some(f=>!ports.staticHost.matchesLayout(request.host,f.path))) {
    capabilityGap = 'HOST_LAYOUT_MISMATCH';
  } else {
    try {
      const profile={...request,criteria,reviewerModel:ports.reviewerModel??request.reviewerModel};
      if (reviews.content || reviews.blind) {
        const provider=ports.role(request.reviewerHost??request.host);
        reviewerBinding=(await bindReadSession(ports.probe,provider,reviewer(profile),signal)).fingerprint;
      }
      binding = await bind(ports.probe,host,profile,signal);
    }
    catch (error) {
      if (signal?.aborted) throw new CoreError('CANCELLED', 'Evaluation planning was cancelled.');
      if (!(error instanceof CoreError) && !(error instanceof Error && error.name === 'AbortError')) throw error;
      capabilityGap = error instanceof CoreError ? error.code : 'CODEX_TIMEOUT';
    }
  }
  if (signal?.aborted) throw new CoreError('CANCELLED', 'Evaluation planning was cancelled.');
  if (inspection && binding && ports.inspectionProof?.hostVersion && binding.version!==ports.inspectionProof.hostVersion)
    throw conflict('The inspection was collected for another host version.');
  const plan: EvaluationPlan = {
    inspection,
    contextSha256:ports.contextSha256,effort:request.effort,speed:request.speed,reviewerEffort:request.reviewerEffort,
    ...(ports.fixture?{fixture:{caseId:ports.fixture.caseId,revision:ports.fixture.revision}}:{}),
    reviewerBinding,reviews,scoringSha256:ports.scoring?.(content,request.reviewerHost??request.host),reviewerHost:request.reviewerHost,
    assemblySha256:ports.plannedAssembly?.({...reviews,task:true,skill:false,lessons:!!lessons?.length})??ports.assemblySha256,
    parentRun:ports.parentRun,reviewerModel:ports.reviewerModel??request.reviewerModel,effectiveScope,userFiles,evaluationId: transaction.files.workspaceRecordId(candidate.project), ...(request.mode === 'baseline' ? {} :
      { changeId: request.changeId, revision: request.revision, activationVersion: candidate.activationVersion }),
    ...(request.blind ? { blind: request.blind } : {}),
    project: candidate.project, target, status: binding ? 'ready' : 'blocked', ...(capabilityGap ? { capabilityGap } : {}),
    createdAt: new Date().toISOString(), mode, ...(baseline ? { baseline } : {}),
    host: request.host, model: request.model, ...(binding ? { hostVersion: binding.version, isolation: binding.isolation } : {}),
    promptSha256: digest(request.prompt), snapshotSha256: snapshotDigest(candidate, inputs), ...(source ? { source } : {}), inputs,
    ...(lessons ? { lessons, lessonUses: uses } : {}), ...(taskKey ? { taskKey } : {}),
    criteria: criteria.map(item => item.kind === 'command' ? { ...item, command: item.command.trim() } : item),
    trialTimeoutMs, runTimeoutMs, maxSessions,maxAttempts, specs,
  };
  if (plan.lessons && binding) ports.lessons(plan, true);
  referencedBaseline(transaction, plan);
  const id=saveEvaluation(transaction, { version: 1, plan, request, runs: [], requests: [] },op);
  return result(id===plan.evaluationId?plan:storedPlan(transaction, candidate.project,op!)!);
}

export function verifyWorkspace(io:EvaluationFiles, { plan, request }: EvaluationRecord, ports: EvaluationPorts) {
  try {
    const candidate = snapshot(request, ports);
    outsideProject(io, candidate.project);
    const inspection=prerequisite(request,candidate.project,ports.inspectionProof);
    if (inspection?.factsSha256!==plan.inspection?.factsSha256 ||
        inspection?.assemblySha256!==plan.inspection?.assemblySha256 ||
        inspection?.revisions.length!==plan.inspection?.revisions.length ||
        inspection?.revisions.some(({rule,revision},index)=>rule!==plan.inspection?.revisions[index]?.rule ||
          revision!==plan.inspection.revisions[index].revision)) throw replan();
    if (plan.lessons) ports.lessons(plan, true);
    const inputs = collectInputs(io, candidate, request.files ?? [],plan.fixture && {...plan.fixture,inputs:plan.inputs},ports.staticHost.directories(plan.host));
    if (candidate.project !== plan.project || (plan.mode !== 'baseline' && candidate.activationVersion !== plan.activationVersion) || snapshotDigest(candidate, inputIdentities(inputs)) !== plan.snapshotSha256 ||
        JSON.stringify(ports.assets.sourceIdentity(request, candidate.project)) !== JSON.stringify(plan.source)) throw replan();
    const mounted = verifiedOverlay(io, ports.staticHost,plan.host,plan.effectiveScope,plan.userFiles,request.userFiles);
    return { candidate, inputs, mounted };
  } catch (error) {
    if (!(error instanceof CoreError) || error.code === 'WORKSPACE_BUSY') throw error;
    throw replan();
  }
}

export async function verifyHost(plan: EvaluationPlan, ports: Pick<EvaluationPorts,'host'|'probe'|'assemblySha256'>, signal?: AbortSignal) {
  if (plan.assemblySha256!==ports.assemblySha256) throw replan();
  const host = ports.host(plan.host);
  if (!host || plan.status !== 'ready') throw new CoreError('EVALUATION_UNAVAILABLE', 'The frozen plan has no supported isolated host.');
  try {
    const binding = await bind(ports.probe,host, plan, signal);
    if (binding.version !== plan.hostVersion || binding.isolation !== plan.isolation) throw replan();
    return { binding:{...binding, effectiveScope:plan.effectiveScope,userFiles:plan.userFiles} };
  } catch (error) {
    if (signal?.aborted) throw new CoreError('CANCELLED', 'Evaluation was cancelled before execution.');
    if (!(error instanceof CoreError) && !(error instanceof Error && error.name === 'AbortError')) throw error;
    throw replan();
  }
}

export async function verifyReviewer(plan:EvaluationPlan,ports:Pick<EvaluationPorts,'role'|'probe'>,signal?:AbortSignal) {
  if (plan.status!=='ready' || !plan.reviewerBinding) throw replan();
  const verified=await bindReadSession(ports.probe,ports.role(plan.reviewerHost??plan.host),reviewer(plan),signal);
  if (verified.fingerprint!==plan.reviewerBinding) throw replan();
  return verified;
}
