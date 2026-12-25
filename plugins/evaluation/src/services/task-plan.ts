import {taskDesign} from './design.js';
import {requireEvaluator} from '../ports/evaluator.js';
import {defaultTrialTimeoutMs,trialCost,requireBudget,sessionBudget} from '../session-budget.js';
import type {EvaluationFiles} from '../storage.js';
import type {EvaluationStorage} from '../storage.js';
import { type WorkspaceService, type StaticWorkspaceAgent, validateCriterion } from '@wombat/workspace';
import { reviewer } from './model-settings.js';
import { digest, recordOperation as operation, type Authorize, type StepWindow } from '@wombat/runtime';
import { CoreError, type EvaluationPlan, type EvaluationTrial } from '../contracts.js';
import { assessedTrial } from './assessment.js';
import {bindingGap,bindReadSession,settings,type SessionBinder,type SessionBinding,type ReadProvider} from '@wombat/runtime';
import { artifactsIntact, collectInputs, entryText, inputIdentities, outsideProject, safeCandidate, safeFile, snapshotDigest } from './task-files.js';
import { overlay, fingerprints, verifiedOverlay } from './overlay.js';
import {note} from '@wombat/runtime';
import { conflict, invalid, readEvaluation, replan, result, saveEvaluation, storedPlan, type CandidateSnapshot, type EvaluationRecord, type PlanRequest } from './records.js';

type CheckBinding=NonNullable<EvaluationPlan['staticCheck']>;
type CheckEvidence=Readonly<{
  project:string; agent:EvaluationPlan['agent']; agentVersion?:string;
  candidate?:{changeId:string;revision:string};
  binding:CheckBinding;
}>;

function prerequisite(request:PlanRequest,project:string,proof?:CheckEvidence):CheckBinding|undefined {
  if (!request.staticCheck) return;
  const candidate=request.mode==='baseline'?undefined:request;
  if (!proof || project!==proof.project || request.agent!==proof.agent || request.effectiveScope==='workspace+user' ||
      candidate?.changeId!==proof.candidate?.changeId || candidate?.revision!==proof.candidate?.revision ||
      proof.binding.reference.checkId!==request.staticCheck.checkId ||
      JSON.stringify(proof.binding.reference.rules)!==JSON.stringify(request.staticCheck.rules) ||
      proof.binding.revisions.length!==request.staticCheck.rules.length ||
      proof.binding.revisions.some(({rule,revision},index)=>!revision || rule!==request.staticCheck!.rules[index]))
    throw conflict('The check does not cover this evaluation target, agent or scope.');
  return proof.binding;
}

function verifyMaterials(check:CheckBinding|undefined,candidate:CandidateSnapshot,inputs:EvaluationPlan['inputs'],baseline:boolean) {
  if (!check) return;
  const mounted=new Map(inputs.map(file=>[file.path,file.sha256]));
  const text=entryText(candidate,baseline);
  if (text!==null) mounted.set(safeCandidate(candidate),digest(text));
  for (const file of candidate.additionalFiles??[]) {
    if (file.unsupported || file.session) continue;
    const content=baseline?file.before:file.after;
    if (content!==null) mounted.set(file.path,digest(content));
  }
  if (check.materials.some(file=>mounted.get(file.path)!==file.sha256))
    throw new CoreError('CHECK_CONFLICT','Required check evidence is not mounted in the frozen trial.');
}

export type EvaluationOptions={
  reuseBaseline?:EvaluationPlan['baseline'];
  reviewPlanId?:string;
  prerequisiteGap?:string;
  checkProof?:CheckEvidence;
  step?:StepWindow;
  probeOnly?:boolean;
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

  environment?:import('@wombat/runtime').EnvironmentCheck;
  probe: import('@wombat/runtime').Probe;
  assets: WorkspaceService['assets'];
  staticAgent:StaticWorkspaceAgent;
  execute?:import('../trial/types.js').TrialRunner;
  evaluator?:import('../ports/evaluator.js').Evaluator;
  scorer:import('../ports/scorer.js').ScoringPorts;
  candidate(changeId: string, revision: string): CandidateSnapshot;
  authorize?:Authorize;

  assemblySha256?:string;
  lessonBinding?:string;

  plannedAssembly?(needs:{content:boolean;blind:boolean;task:boolean;skill:boolean}):string;
  interactionSha256:string;
  methodSha256:string;
  scoring(content:boolean,agent:EvaluationPlan['agent']):string;

  lessons:import('@wombat/workspace').LessonResolver;

  role?(agent:EvaluationPlan['agent']):ReadProvider|undefined;
  agent(agent: EvaluationPlan['agent']): SessionBinder | undefined;
};

function snapshot(request: PlanRequest, ports: EvaluationPorts) {
  const prior=request.mode==='baseline'?undefined:ports.candidate(request.changeId,request.revision);
  const {project,target}=request.mode==='baseline'?request:prior!;
  if (prior?.companions && request.companions && JSON.stringify(prior.companions)!==JSON.stringify(request.companions))
    throw conflict('Compare the complete authorized Harness tree.');
  const companions=prior?.companions??request.companions;
  return companions?ports.assets.treeSnapshot({project,target,agent:request.agent,companions},prior)
    :prior??ports.assets.baselineSnapshot(project,target);
}

export function previewComparison(criteria:EvaluationPlan['criteria'],method:import('../ports/evaluator.js').Evaluator) {
  const design=taskDesign(method,{mode:'compare',reuseBaseline:false,probe:false,
    content:criteria.some(rule=>rule.kind==='content'),blind:false});
  return trialCost(design.variants.length,design.content,design.blind).estimated;
}

export function baselineKey(plan: EvaluationPlan, includeLessons = true,scoring=plan.scoringSha256): string {
  return digest(JSON.stringify([plan.project, plan.snapshotSha256, plan.promptSha256, plan.interactionSha256, scoring,
    plan.effort,plan.speed,!plan.probeOnly && plan.reviewerBinding ? [plan.reviewerAgent??plan.agent,plan.reviewerBinding,reviewer(plan)] : null,plan.effectiveScope ?? 'workspace',plan.userFiles ?? [],plan.taskKey, includeLessons ? plan.lessonBinding : null, includeLessons ? plan.lessons?.map(item => [item.lessonId, item.revision]) : null,
    plan.agent, plan.agentVersion, plan.isolation, plan.environment?.fingerprint, plan.requires, plan.model, plan.trialTimeoutMs, plan.blind?.path, plan.blind?.dimensions,
    plan.criteria.map(item => item.kind === 'command' ? [item.id, item.kind, item.purpose, item.mandatory!==false, item.command] :
      [item.id, item.kind, item.purpose, item.mandatory!==false, item.path, item.kind === 'content' ? item.rubric : item.expectedSha256])]));
}

export function referencedBaseline(transaction: EvaluationStorage, plan: EvaluationPlan): EvaluationTrial | undefined {
  const ref = plan.baseline;
  if (!ref) return undefined;
  const previous = readEvaluation(transaction, ref.evaluationId);
  const run = previous.runs.find(item => item.runId === ref.runId);
  const trial = run?.trials.find(item => item.trialId === ref.trialId);
  const spec = previous.plan.specs.find(item => item.specId === trial?.specId);
  const latest = run?.trials.filter(item => item.specId === spec?.specId).at(-1);
  if (baselineKey(plan) !== baselineKey({...previous.plan,probeOnly:plan.probeOnly},true,plan.scoringSha256) ||
      (JSON.stringify(plan.source) !== JSON.stringify(previous.plan.source)) ||
      (run?.status === 'running' || run?.status === 'awaiting_review') || !trial || latest !== trial ||
      spec?.variant !== 'baseline' || trial.status !== 'completed' || !artifactsIntact(transaction.files, trial)) {
    throw conflict('The referenced baseline no longer matches the plan or its evidence cannot be verified. Create a new evaluation plan.');
  }
  if (!run) throw replan();
  return assessedTrial(transaction, previous.plan,run,trial,ref,plan.scoringSha256);
}

export async function bind(ports:Pick<EvaluationPorts,'probe'|'environment'>,agent:SessionBinder,
    plan:Pick<EvaluationPlan,'model'|'effort'|'speed'|'project'|'requires'|'fixture'|'parentRun'>,signal?:AbortSignal) {
  const check=ports.environment;
  if (!check) throw new CoreError('CAPABILITY_UNAVAILABLE','Missing environment check.');
  const deadline=AbortSignal.timeout(30000);
  const cancel=signal?AbortSignal.any([deadline,signal]):deadline;
  const source=plan.fixture||plan.parentRun?.kind==='suite'?'Case':'Task';
  const requirements=(plan.requires??[]).map(name=>({name,source}));
  return ports.probe(async(home,cwd)=>{
    const {binding:environment,preview}=await check.bind({home,cwd,project:plan.project,signal:cancel,requirements});
    const binding=await agent.bind(home,cwd,plan.model,cancel,settings(plan),preview);
    return {binding,environment};
  });
}

export async function createPlan(transaction: EvaluationStorage, request: PlanRequest, ports: EvaluationPorts, signal?: AbortSignal) {
  if (!request.prompt.trim() || !request.model.trim() || /[\x00-\x1f\x7f]/.test(request.model)) {
    throw invalid('Supply a task prompt and a fixed agent model.');
  }
  if (request.reviewerModel!==undefined && (!note(request.reviewerModel)||ports.reviewerModel && ports.reviewerModel!==request.reviewerModel))
    throw invalid('Choose a fixed reviewer model.');
  const candidate = snapshot(request, ports);
  if (candidate.companions) request={...request,companions:candidate.companions};
  outsideProject(transaction.files, candidate.project);
  const staticCheck=prerequisite(request,candidate.project,ports.checkProof);
  const op=operation(ports.parentRun?'child.plan':'evaluation.plan',request.operationId,{
    request,probeOnly:ports.probeOnly,parent:ports.parentRun,fixture:ports.fixture?.revision,reviewer:ports.reviewerModel,edit:ports.edit,
    assembly:ports.assemblySha256,lessonBinding:request.lessons?.length?ports.lessonBinding:undefined,context:ports.contextSha256,
  });
  const prior=op && storedPlan(transaction, candidate.project,op);
  if (prior) return result(prior);
  const target = safeCandidate(candidate);
  const { lessons, taskKey } = request;
  const edit = ports.edit ?? (request.mode === 'baseline' ? undefined :
    { before: candidate.baseline, after: candidate.candidate });
  const { criteria, uses } = ports.lessons({ project: candidate.project, target, agent: request.agent,
    lessons, taskKey, criteria: request.criteria }, !!ports.edit, edit);
  const seen = new Set<string>();
  if (!criteria.some(item=>item.mandatory!==false)) throw invalid('Specify at least one mandatory criterion.');
  const artifacts = new Set<string>();
  for (const item of criteria) {
    validateCriterion(item, target);
    for (const file of candidate.additionalFiles??[]) if (!file.unsupported && !file.session) validateCriterion(item,file.path);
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
  const supported=!request.userFiles?.length || ports.staticAgent.supportsOverlay(request.agent);
  const userFiles = supported?fingerprints(overlay(transaction.files, ports.staticAgent,request.agent,effectiveScope, request.userFiles)):[];
  const files = collectInputs(transaction.files, candidate, request.files ?? [],ports.fixture,ports.staticAgent.directories(request.agent));
  const inputs = inputIdentities(files);
  verifyMaterials(staticCheck,candidate,inputs,request.mode==='baseline');
  if (ports.parentRun) {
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
  const content=criteria.some(c=>c.kind==='content');
  const probe=!!ports.probeOnly;
  const design=taskDesign(requireEvaluator(ports.evaluator),{mode,reuseBaseline:!!baseline,probe,content,blind:!!request.blind});
  const {variants,reviewPolicy}=design;
  const specs:EvaluationPlan['specs']=variants.map(variant=>variant==='baseline'
    ?{specId:variant,variant}:{specId:variant,variant,revision:'revision' in request?request.revision:undefined});
  const trialTimeoutMs = request.trialTimeoutMs ?? Math.min(defaultTrialTimeoutMs,ports.timeLimitMs??Infinity,request.runTimeoutMs??Infinity);
  const maxRunMs=1200000;
  if (trialTimeoutMs<1000 || trialTimeoutMs>300000 || !Number.isInteger(trialTimeoutMs))
    throw invalid('The trial timeout must be between 1000 and 300000 milliseconds.');
  // Leave room for checkpointing so a one-second timeout can still admit a retry.
  const runTimeoutMs = Math.min(ports.timeLimitMs??Infinity, request.runTimeoutMs ?? Math.min(maxRunMs, trialTimeoutMs * (specs.length * (design.content ? 3 : 1) + (design.blind ? 2 : 1)) + 1000));
  const maxAttempts = request.maxAttempts ?? specs.length * 2;
  const maxSessions=request.maxSessions??
    maxAttempts*(design.content?5:1)+(design.blind?2:0);
  const cost=trialCost(specs.length,design.content,design.blind);
  requireBudget(sessionBudget(cost.minimum,cost.estimated,maxSessions));
  if (maxAttempts < specs.length || runTimeoutMs < trialTimeoutMs || runTimeoutMs > maxRunMs) {
    throw invalid('The evaluation budget cannot start all planned trials.');
  }

  const reviews={content:design.content||!!ports.reviews?.content,blind:design.blind||!!ports.reviews?.blind||(!probe&&!!request.blind)};
  const agent = ports.agent(request.agent);
  let binding: SessionBinding | undefined;
  let environment:EvaluationPlan['environment'],environmentError:string|undefined;
  let reviewerBinding:string|undefined;
  let capabilityGap: string | undefined;
  const review=reviewer({...request,reviewerModel:ports.reviewerModel??request.reviewerModel});
  if (ports.prerequisiteGap) capabilityGap=ports.prerequisiteGap;
  else if ((reviews.content || reviews.blind) && !ports.role?.(review.agent)) capabilityGap='REVIEW_SESSION_UNAVAILABLE';
  else if (reviews.content && !ports.role?.(review.agent)?.reviewFiles) capabilityGap='REVIEW_SESSION_UNAVAILABLE';
  else if (!supported) capabilityGap = 'OVERLAY_UNAVAILABLE';
  else if (!agent) capabilityGap = 'ISOLATED_EXECUTION_UNAVAILABLE';
  else if (!ports.staticAgent.matchesLayout(request.agent,target) || candidate.additionalFiles?.some(f=>!f.unsupported && !f.session &&
      !(request.companions && ports.assets.layout.component(request.agent,f.path)?.trial==='resource') &&
      !ports.staticAgent.matchesLayout(request.agent,f.path))) {
    capabilityGap = 'AGENT_LAYOUT_MISMATCH';
  } else {
    try {
      const profile={...request,criteria,reviewerModel:ports.reviewerModel??request.reviewerModel};
      if (reviews.content || reviews.blind) {
        const provider=ports.role?.(review.agent);
        reviewerBinding=(await bindReadSession(ports.probe,provider,review,signal)).fingerprint;
      }
      ({binding,environment}=await bind(ports,agent,{...profile,project:candidate.project,
        fixture:ports.fixture,parentRun:ports.parentRun},signal));
    }
    catch (error) {
      capabilityGap=bindingGap(error,signal);
      if (error instanceof CoreError && error.code==='ENVIRONMENT_UNAVAILABLE') environmentError=error.message;
    }
  }
  if (signal?.aborted) throw new CoreError('CANCELLED', 'Evaluation planning was cancelled.');
  if (staticCheck && binding && ports.checkProof?.agentVersion && binding.version!==ports.checkProof.agentVersion)
    throw conflict('The check was collected for another agent version.');
  const plan: EvaluationPlan = {
    staticCheck,
    probeOnly:ports.probeOnly,contextSha256:ports.contextSha256,effort:request.effort,speed:request.speed,reviewerEffort:review.effort,reviewerSpeed:review.speed,
    ...(ports.fixture?{fixture:{caseId:ports.fixture.caseId,revision:ports.fixture.revision}}:{}),
    methodSha256:ports.methodSha256,interactionSha256:ports.interactionSha256,reviewPolicy,
    reviewerBinding,reviews,scoringSha256:ports.scoring(design.content,review.agent),reviewerAgent:review.agent,
    lessonBinding:lessons?.length?ports.lessonBinding:undefined,
    assemblySha256:ports.plannedAssembly?.({...reviews,task:true,skill:false})??ports.assemblySha256,
    parentRun:ports.parentRun,reviewerModel:review.model,effectiveScope,userFiles,evaluationId: transaction.files.workspaceRecordId(candidate.project), ...(request.mode === 'baseline' ? {} :
      { changeId: request.changeId, revision: request.revision, activationVersion: candidate.activationVersion }),
    ...(request.blind ? { blind: request.blind } : {}),
    project: candidate.project, target, status: binding ? 'ready' : 'blocked', ...(capabilityGap ? { capabilityGap } : {}),
    createdAt: new Date().toISOString(), mode, ...(baseline ? { baseline } : {}),
    environment,environmentError,requires:request.requires,
    agent: request.agent, model: request.model, ...(binding ? { agentVersion: binding.version, isolation: binding.isolation } : {}),
    ...(request.companions?{companions:request.companions}:{}),
    promptSha256: digest(request.prompt), snapshotSha256: snapshotDigest(candidate, inputs), ...(source ? { source } : {}), inputs,
    ...(lessons ? { lessons, lessonUses: uses } : {}), ...(taskKey ? { taskKey } : {}),
    criteria: criteria.map(item => item.kind === 'command' ? { ...item, command: item.command.trim() } : item),
    trialTimeoutMs, runTimeoutMs, maxSessions,maxAttempts, specs,
  };
  if (plan.lessons && binding) ports.lessons(plan, true);
  if (ports.reuseBaseline) {
    const {plan:prior,runs}=readEvaluation(transaction,ports.reuseBaseline.evaluationId);
    if (prior.mode!=='baseline'||prior.target!==plan.target||prior.project!==plan.project||
        !runs.some(run=>run.status==='completed' && run.runId===ports.reuseBaseline?.runId &&
          run.baseline?.assessmentId===ports.reuseBaseline?.assessmentId)||
        prior.methodSha256!==plan.methodSha256||prior.scoringSha256!==plan.scoringSha256||
        JSON.stringify(prior.staticCheck)!==JSON.stringify(plan.staticCheck)||
        JSON.stringify(prior.fixture)!==JSON.stringify(plan.fixture))
      throw conflict('The referenced baseline belongs to different frozen conditions.');
    referencedBaseline(transaction,{...plan,baseline:ports.reuseBaseline});
  }
  referencedBaseline(transaction, plan);
  const id=saveEvaluation(transaction, { version: 1, plan, request, runs: [], requests: [] },op);
  return result(id===plan.evaluationId?plan:storedPlan(transaction, candidate.project,op!)!);
}

export function verifyWorkspace(io:EvaluationFiles, { plan, request }: EvaluationRecord, ports: EvaluationPorts) {
  try {
    // A Suite replays its pinned inputs, including on resume. Using the
    // result to change the current project still requires a live check.
    if(plan.fixture && plan.parentRun?.kind!=='suite')ports.assets.verifyCaseInputs(plan.project,plan.fixture);
    const candidate = snapshot(request, ports);
    outsideProject(io, candidate.project);
    const staticCheck=prerequisite(request,candidate.project,ports.checkProof);
    if (JSON.stringify(staticCheck?.materials)!==JSON.stringify(plan.staticCheck?.materials) || staticCheck?.factsSha256!==plan.staticCheck?.factsSha256 ||
        staticCheck?.assemblySha256!==plan.staticCheck?.assemblySha256 ||
        staticCheck?.revisions.length!==plan.staticCheck?.revisions.length ||
        staticCheck?.revisions.some(({rule,revision},index)=>rule!==plan.staticCheck?.revisions[index]?.rule ||
          revision!==plan.staticCheck.revisions[index].revision)) throw replan();
    if (plan.lessons?.length && plan.lessonBinding!==ports.lessonBinding) throw replan();
    if (plan.lessons) ports.lessons(plan, true);
    const inputs = collectInputs(io, candidate, request.files ?? [],plan.fixture && {...plan.fixture,inputs:plan.inputs},ports.staticAgent.directories(plan.agent));
    verifyMaterials(staticCheck,candidate,inputIdentities(inputs),request.mode==='baseline');
    if (candidate.project !== plan.project || (plan.mode !== 'baseline' && candidate.activationVersion !== plan.activationVersion) || snapshotDigest(candidate, inputIdentities(inputs)) !== plan.snapshotSha256 ||
        JSON.stringify(ports.assets.sourceIdentity(request, candidate.project)) !== JSON.stringify(plan.source)) throw replan();
    const mounted = verifiedOverlay(io, ports.staticAgent,plan.agent,plan.effectiveScope,plan.userFiles,request.userFiles);
    return { candidate, inputs, mounted };
  } catch (error) {
    if (!(error instanceof CoreError) || error.code === 'WORKSPACE_BUSY') throw error;
    throw replan();
  }
}

export async function verifyAgent(plan: EvaluationPlan, ports: Pick<EvaluationPorts,'agent'|'probe'|'assemblySha256'|'environment'|'interactionSha256'|'methodSha256'>, signal?: AbortSignal) {
  if (plan.assemblySha256!==ports.assemblySha256 || plan.interactionSha256!==ports.interactionSha256 || plan.methodSha256!==ports.methodSha256) throw replan();
  const agent = ports.agent(plan.agent);
  if (!agent || plan.status !== 'ready') throw new CoreError('EVALUATION_UNAVAILABLE', 'The frozen plan has no supported isolated agent.');
  try {
    const {binding,environment}=await bind(ports,agent,plan,signal);
    if (!plan.environment || environment.fingerprint!==plan.environment.fingerprint)
      throw conflict('Execution environment changed. Create a new plan and baseline.');
    if (binding.version !== plan.agentVersion || binding.isolation !== plan.isolation) throw replan();
    return { binding:{...binding, effectiveScope:plan.effectiveScope,userFiles:plan.userFiles} };
  } catch (error) {
    if (signal?.aborted) throw new CoreError('CANCELLED', 'Evaluation was cancelled before execution.');
    if (error instanceof CoreError && error.code==='ENVIRONMENT_UNAVAILABLE')
      throw conflict(error.message+' Create a new plan and baseline.');
    if (error instanceof CoreError && error.code==='CHANGE_CONFLICT') throw error;
    if (!(error instanceof CoreError) && !(error instanceof Error && error.name === 'AbortError')) throw error;
    throw replan();
  }
}

export async function verifyReviewer(plan:EvaluationPlan,ports:Pick<EvaluationPorts,'role'|'probe'>,signal?:AbortSignal) {
  if (plan.status!=='ready' || !plan.reviewerBinding) throw replan();
  const verified=await bindReadSession(ports.probe,ports.role?.(plan.reviewerAgent??plan.agent),reviewer(plan),signal);
  if (verified.fingerprint!==plan.reviewerBinding) throw replan();
  return verified;
}
