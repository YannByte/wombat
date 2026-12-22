import {materialInstructions} from './instructions.js';
import {revisions,archivedEdit} from './batch-context.js';
import {hostTask,roleView,type HandoffFiles,materialIndex} from '@wombat/runtime';
import {assessmentView} from './history.js';
import {selectAgent} from '@wombat/runtime';
import {bindReadSession,type ReadAgent} from '@wombat/runtime';
import { isReflectionResult } from '../generated/validate-records.js';
import {revisionDelta} from '@wombat/workspace';
import type {Improver} from '../improver.js';
import {sameTrial} from './selection.js';
import {attemptsOf,openExploration} from './exploration-record.js';
import type {Reflector,ReflectionAdvice} from '../ports/reflector.js';
import type {ImprovementStorage} from '../storage.js';
import type { EvaluationEvidence } from '../service.js';
import {settings} from '@wombat/runtime';
import { digest } from '@wombat/runtime';
import { CoreError, type Command, type Attribution, type ReflectionResult } from '../contracts.js';
import {sameAssessment} from '@wombat/evaluation';
import {exact,note,type CallContext} from '@wombat/runtime';
import { outsideProject } from '@wombat/workspace';
import path from 'node:path';

const invalid=(message:string)=>new CoreError('INVALID_ARGUMENT',message);

type ReflectionPorts=Pick<import('./plan-exploration.js').ImprovementPorts,'assets'|'authorize'|'archivedRevision'> & {host?:{files:HandoffFiles;reply?:unknown};readAgent?:ReadAgent;call?:import('@wombat/runtime').StructuredCall};
type Request = Extract<Command, { action: 'reflection' }>;

const size = 1024 * 1024;

export function reviewReflection(transaction: ImprovementStorage, id: string): ReflectionResult {
  const ws=transaction.files.locate(id);
  const value=ws && transaction(ws,db=>db.read('reflection',id)?.value);
  if (!ws || !isReflectionResult(value) || value.kind!=='reflection' || value.project!==ws.project || value.reflectionId!==id)
    throw new CoreError('INVALID_RECORD','Unsupported or damaged reflection.');
  return value;
}

type Attribute = (ref: Attribution['candidate'], feedback?: string) => Attribution;

export function reflectionBaseline(evaluation:EvaluationEvidence,read:ReflectionPorts['archivedRevision'],
    ref:Parameters<EvaluationEvidence['trialEvidence']>[0]) {
  const {plan,changeId,revision}=evaluation.trialEvidence(ref);
  if (plan.parentRun?.kind!=='exploration') return;
  const {baseline}=archivedEdit(read,plan,{changeId,revision});
  if (!baseline || baseline.runId!==plan.parentRun.id)
    throw invalid('Choose a comparison with a verifiable exploration.');
  return {baseline,changeId,revision};
}

export class ReflectionHandoff extends Error{
  constructor(readonly handoff:object){super('Review the frozen observations.');}
}

export async function reflect(transaction: ImprovementStorage, evaluation: EvaluationEvidence, request: Request, ports: ReflectionPorts, attribute: Attribute, method:Pick<Improver,'id'|'revision'|'reflection'>|undefined, outer?: AbortSignal) {
  if(!!ports.host!==!!request.handoff||ports.host&&request.suggestion)throw invalid('Select one reflection source.');
  if ('verification' in request) {
    for (const ref of [request.verification,...request.alternatives??[]]) {
      const origin=reflectionBaseline(evaluation,ports.archivedRevision,ref);
      if (!origin) continue;
      const {baseline,changeId,revision}=origin;
      const {report}=openExploration(transaction,evaluation,baseline);
      if (method && (method.id!==report.method || method.revision!==report.methodRevision)) throw invalid('Use the original improvement method for reflection.');
      const recorded=report.batches.some(round=>round.completed && revisions(round).some(c=>
        c.changeId===changeId && c.revision===revision && sameAssessment(c.verification,ref)));
      if (report.status!=='stopped' || !recorded || !report.selection?.selected && evaluation.readPlan(baseline.evaluationId).probeOnly)
        throw invalid('Finish the exploration and seal the selection before reflection.');
    }
  }
  const value = await analyze(transaction, evaluation, request, ports, attribute, method, outer);
  if(ports.host&&!value.hostReview)return value;
  outsideProject(transaction.files, value.project);
  value.reflectionId = transaction.files.workspaceRecordId(value.project);
  const json=JSON.stringify(value);
  if (Buffer.byteLength(json) > size) throw new CoreError('RESOURCE_LIMIT', 'The reflection exceeds its storage limit.');
  return transaction(transaction.files.open(value.project),db=>{
    const key=value.hostReview?.handoffId;
    if(key){
      const prior=db.read('review-reflection',key);
      if(prior){
        const saved=typeof prior.value==='string'&&db.read('reflection',prior.value)?.value;
        if(!isReflectionResult(saved)||saved.hostReview?.outputSha256!==value.hostReview?.outputSha256)
          throw new CoreError('CHANGE_CONFLICT','The saved reflection changed.');
        return saved;
      }
      db.save('review-reflection',key,value.reflectionId!,0);
    }
    db.save('reflection',value.reflectionId!,value,0);
    return value;
  });
}

async function analyze(transaction:ImprovementStorage, evaluation: EvaluationEvidence, request: Request, ports: ReflectionPorts, attribute: Attribute, method:Pick<Improver,'id'|'revision'|'reflection'>|undefined, outer?: AbortSignal): Promise<ReflectionResult> {
  const io=transaction.files;
  const timeout = AbortSignal.timeout(90000);
  const signal = outer ? AbortSignal.any([outer, timeout]) : timeout;
  let context: CallContext|undefined;
  let evidence: { id: string; observation: string }[];
  let feedback: string | undefined;
  let execution;
  let result: ReflectionResult;
  if ('baseline' in request) {
    const {baseline,attemptIds,planId}=request;
    const {report}=openExploration(transaction,evaluation,baseline,undefined,undefined,undefined,planId);
    if (method && (method.id!==report.method || method.revision!==report.methodRevision)) throw invalid('Use the original improvement method for reflection.');
    const {selection}=report;
    if (!selection || !selection.selected || !attemptIds.length || new Set(attemptIds).size!==attemptIds.length)
      throw invalid('Choose distinct attempts from a sealed exploration.');
    if (request.suggestion && (request.reflectorAgent || request.reflectorModel || request.reflectorEffort || request.reflectorSpeed))
      throw invalid('Choose a submitted reflection or a reflector session.');
    const plan=evaluation.readPlan(planId??baseline.evaluationId);
    const history=attemptsOf(report);
    const approved=attemptIds.map(id=>{
      const attempt=history.find(a=>a.attemptId===id);
      const trial=attempt?.evidence;
      if (!attempt || !trial) throw invalid('The selected attempt has no completed trial.');
      const source=evaluation.probeEvidence(trial,baseline);
      const revision=attempt.revision;
      if (revision?.changeId!==source.changeId || revision?.revision!==source.revision)
        throw invalid('The trial and revision do not match.');
      const edit=revision && archivedEdit(ports.archivedRevision,plan,revision);
      const components=edit?revisionDelta(edit.before,edit.after).added.map(({line,sha256})=>({line,sha256})):[];
      if (components.length>64) throw invalid('Too many changes to attribute in one reflection.');
      return {source,edit,ref:{attemptId:id,trial,revision,components,selected:sameTrial(selection.selected,trial)}};
    });
    const primary=approved[0];
    const exploration={explorationId:report.explorationId,baseline,seal:selection.seal,reason:selection.reason,
      attempts:approved.map(item=>item.ref)};
    result={kind:'reflection',outputVersion:1,project:plan.project,agent:plan.agent,exploration,attempts:[]};
    if (primary.ref.components.length>1) result.gap='NO_ISOLATED_EFFECT';
    evidence=approved.flatMap(({source,ref})=>source.trial.criteria.filter(c=>c.status!=='unconfirmed')
      .map(c=>({id:ref.attemptId+'/'+c.criterionId,observation:JSON.stringify(c)})));
    evidence.push({id:'selection',observation:selection.reason});
    feedback=request.feedback;
    if (!request.suggestion&&!ports.host) {
      const profile=selectAgent(plan,{agent:request.reflectorAgent,model:request.reflectorModel,effort:request.reflectorEffort,speed:request.reflectorSpeed});
      const verified=await bindReadSession(io.probe,ports.readAgent?.(profile.agent),profile,signal);
      context={...verified,...profile,timeoutMs:plan.trialTimeoutMs,signal};
    }
    if(context||ports.host){
      const view=assessmentView(evaluation,context?.session.bundleReview);
      const items=approved.map(({source,ref},n)=>view.add('trial'+n,ref.trial,source.trial));
      const base=primary.source.base;
      if (base) items.push(view.add('baseline',baseline,base));
      Object.assign(view.files,materialIndex('edits',approved.map(({ref,edit},n)=>({
        assessment:items[n].id,attemptId:ref.attemptId,components:ref.components,before:edit&&view.catalog.payload(edit.before),after:edit&&view.catalog.payload(edit.after),
      }))));
      execution={files:view.files,edits:'evidence/edits-index.json',trace:items[0].trace,assessments:items};
    }
  } else if ('verification' in request) {
    const { verification } = request;
    if (request.suggestion && (request.reflectorAgent || request.reflectorModel || request.reflectorEffort || request.reflectorSpeed))
      throw invalid('Choose a submitted reflection or a reflector session.');
    const { plan, run, trial, base } = evaluation.trialEvidence(verification);
    const attribution = attribute(verification, request.feedback);
    const seen = new Set([verification.trialId]);
    const alternatives = request.alternatives?.map(ref => {
      const other = attribute(ref);
      if (!attribution.baseline || !sameAssessment(other.baseline, attribution.baseline) || seen.has(ref.trialId)) {
        throw invalid('Select distinct alternatives compared against the same baseline trial.');
      }
      seen.add(ref.trialId);
      return other;
    });
    result = { kind: 'reflection', outputVersion: 1, agent: plan.agent, project: plan.project, verification, attribution, alternatives, attempts: [] };
    if (attribution.reason) {
      result.gap=attribution.reason;
      if (attribution.reason!=='NO_ISOLATED_EFFECT' || !attribution.components.length) return result;
    }
    if (!request.suggestion&&!ports.host) {
      const profile=selectAgent(plan,{agent:request.reflectorAgent,model:request.reflectorModel,effort:request.reflectorEffort,speed:request.reflectorSpeed});
      if (!note(profile.model)) throw invalid('Select a reflector model.');
      const reader=ports.readAgent?.(request.reflectorAgent??plan.agent);
      const verified=await bindReadSession(io.probe,reader,profile,signal);
      context={...verified,...profile,timeoutMs:plan.trialTimeoutMs,signal};
    }
    evidence = trial.criteria.filter(item => item.status !== 'unconfirmed').map(item => ({
      id: item.criterionId, observation: JSON.stringify({ result: item, outcome: run.comparisons.find(row => row.criterionId === item.criterionId)?.outcome }),
    }));
    if (context||ports.host) {
      const view=assessmentView(evaluation,context?.session.bundleReview);
      const selected=view.add('trial',verification,trial);
      // Do not publish other branches unless the request names them explicitly.
      const others=request.alternatives?.map((ref,i)=>view.add('alternative'+i,ref,evaluation.trialEvidence(ref).trial));
      const original=base && attribution.baseline && view.add('baseline',attribution.baseline,base);
      const edits=[attribution,...alternatives??[]].map(item=>{
        const {before,after}=archivedEdit(ports.archivedRevision,plan,item);
        if ((before===null?null:digest(before))!==item.beforeSha256 || digest(after)!==item.afterSha256)
          throw invalid('The archived edit does not match the attribution.');
        return {assessment:view.lookup(item.candidate)?.id,before:view.catalog.payload(before),after:view.catalog.payload(after),components:item.components};
      });
      Object.assign(view.files,materialIndex('edits',edits));
      execution={files:view.files,edits:'evidence/edits-index.json',trace:selected.trace,
        assessments:[selected,...original?[original]:[],...(others??[])]};
    }
    feedback = request.feedback;

  } else {
    if (!path.isAbsolute(request.project) || !ports.host&&!note(request.model)) throw invalid('Select an absolute workspace and a model.');
    const project = io.projectRoot(request.project);
    outsideProject(io, project);
    const source = ports.assets.sourceIdentity(request, project)!;
    evidence = [{ id: 'correction', observation: ports.assets.correctionText(project, source) }];
    result = { kind: 'reflection', outputVersion: 1, agent: request.agent, project, source, attempts: [] };
    if (!request.suggestion&&!ports.host) {
      const agent = ports.readAgent?.(request.agent);
      if (!agent) return { ...result, gap: 'ISOLATED_EXECUTION_UNAVAILABLE' };
      const verified=await bindReadSession(io.probe,agent,{...request,model:request.model!},signal);
      context={...verified,model:request.model!,...settings(request),timeoutMs:30000,signal};
    }
  }
  if (!evidence.length) return { ...result, gap: 'NO_CONFIRMED_OBSERVATION' };
  const accept=(value:unknown):ReflectionAdvice|undefined => {
    if (result.exploration && !result.exploration.attempts[0].components.length && (!exact(value,['noEntry']) || !note(value.noEntry))) return;
    if (result.gap==='NO_ISOLATED_EFFECT') {
      // Joint evidence can describe changes but cannot authorize a single-edit lesson.
      const components=result.attribution?.components??result.exploration!.attempts[0].components;
      if (!exact(value,['noEntry','edits']) || !note(value.noEntry) || !Array.isArray(value.edits) ||
          value.edits.length!==components.length) return;
      const edits:NonNullable<ReflectionResult['edits']>=[];
      for (const [i,item] of value.edits.entries()) {
        if (!exact(item,['line','evidence','delta','limitation']) || item.line!==components[i].line ||
            !note(item.evidence) || !evidence.some(e=>e.id===item.evidence) ||
            !note(item.delta) || !note(item.limitation)) return;
        edits.push({line:components[i].line,evidence:item.evidence,delta:item.delta,limitation:item.limitation});
      }
      return {noEntry:value.noEntry,edits};
    }
    if (exact(value,['noEntry']) && note(value.noEntry)) return {noEntry:value.noEntry};
    if (!exact(value, ['cue','practice','observation','evidence','hypothesis','nextTest','limitation'])) return;
    const { cue, practice, observation, evidence: id, hypothesis, nextTest, limitation } = value;
    if (!note(cue) || !note(practice)) return;
    if (!note(observation) || !note(id) || !evidence.some(item => item.id === id) ||
        !note(hypothesis) || !note(nextTest) || !note(limitation)) return;
    return { cue, practice, observation, evidence: id, hypothesis, nextTest, limitation };
  };
  if (request.suggestion) {
    const proposal=accept(request.suggestion);
    if (!proposal) throw invalid('Cite a verified observation and supply a valid reflection.');
    ports.authorize?.({effects:['read'],project:result.project,operation:'reflection.create',details:{
      request,role:'reflector',origin:'current',sessions:0,evidence,
    }});
    return {...result,origin:'current',...('noEntry' in proposal ? proposal : {proposal})};
  }
  const reflector=method?.reflection;
  if (execution) Object.assign(execution.files,materialIndex('observations',{evidence,attribution:result.attribution,alternatives:result.alternatives}));
  const input:Parameters<Reflector>[0]={
    evidence:execution?evidence.map(({id})=>({id,observation:'evidence/observations-index.json'})):evidence,edits:execution?.edits,trace:execution?.trace,assessments:execution?.assessments,feedback,exploration:result.exploration,attribution:execution?undefined:result.attribution,alternatives:execution?undefined:result.alternatives,
  };
  if(ports.host&&reflector){
    const {materials,files}=roleView(execution?.files??{});
    const identity={request,source:result.source,method:method?.id,revision:method?.revision,materials};
    ports.authorize?.({effects:['read'],operation:'reflection.create',project:result.project,details:identity});
    const outcome=hostTask(transaction,ports.host.files,result.project,{
      role:'reflector',data:{...input,materials},identity,materials:files,evidence:evidence.map(item=>item.id),
      contract:reflector(structuredClone({...input,attribution:result.attribution})),accept:value=>{
        const advice=accept(value);
        return advice?{advice}:undefined;
      }
    },ports.host.reply);
    if(!outcome.review)throw new ReflectionHandoff(outcome.handoff!);
    const {advice,actor,inheritance,handoffId,outputSha256,evidence:refs,gaps}=outcome.review;
    return {...result,origin:'current',hostReview:{actor,inheritance,handoffId,outputSha256,evidence:refs,gaps},
      ...'noEntry' in advice?advice:{proposal:advice}};
  }
  if (!context || !reflector || !ports.call) throw invalid('Select a reflection source.');
  result.origin='isolated';
  result.reflectorAgent='verification' in request || 'baseline' in request?request.reflectorAgent??result.agent:request.agent;
  ports.authorize?.({effects:['model'],project:result.project,operation:'reflection.create',
    bindings:{models:[context.model],sessions:2},details:{
    request,agent:result.reflectorAgent,role:'reflector',model:context.model,...settings(context),isolation:context.binding.isolation,agentVersion:context.binding.version,
    timeoutMs:90000,sessions:2,evidence,materials:execution?digest(JSON.stringify(execution)):undefined,
  }});
  const suggestion=await ports.call({...context,maxAttempts:2,materialInstructions,materials:execution?.files},result.attempts,'reflector',
    input,reflector(structuredClone({...input,attribution:result.attribution})),accept);
  const accepted=accept(suggestion);
  if (accepted && 'noEntry' in accepted) return {...result,...accepted};
  if (accepted) result.proposal=accepted;
  if (!result.proposal) result.gap = result.attempts.at(-1)?.reason ?? 'REFLECTION_UNAVAILABLE';
  return result;
}
