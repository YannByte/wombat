import {selectAgent} from '@wombat/runtime';
import {bindReadSession,type ReadAgent} from '@wombat/runtime';
import { isReflectionResult } from '@wombat/protocol/records';
import {openExploration} from './exploration-record.js';
import type {Reflector} from '../ports/reflector.js';
import type {ImprovementStorage} from '../storage.js';
import type { EvaluationEvidence } from '../service.js';
import {settings} from '@wombat/runtime';
import { digest } from '@wombat/runtime';
import { CoreError, type Command, type Attribution, type ReflectionResult } from '@wombat/protocol/contracts';
import {sameAssessment} from '@wombat/evaluation';
import {exact,note,type CallContext} from '@wombat/runtime';
import { outsideProject } from '@wombat/workspace';
import path from 'node:path';

const invalid=(message:string)=>new CoreError('INVALID_ARGUMENT',message);

type ReflectionPorts=Pick<import('./plan-exploration.js').ImprovementContext,'assets'|'authorize'> & {readAgent?:ReadAgent};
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

export async function reflect(transaction: ImprovementStorage, evaluation: EvaluationEvidence, request: Request, ports: ReflectionPorts, attribute: Attribute, reflector:Reflector|undefined, outer?: AbortSignal) {
  if ('verification' in request) {
    for (const ref of [request.verification,...request.alternatives??[]]) {
      const {plan}=evaluation.trialEvidence(ref);
      if (plan.parentRun?.kind!=='exploration') continue;
      if (!plan.baseline || plan.baseline.runId!==plan.parentRun.id)
        throw invalid('Choose a primary comparison with a verifiable exploration.');
      const {report}=openExploration(transaction,evaluation,plan.baseline);
      if (report.status!=='stopped' || !report.rounds.some(round=>round.selection &&
          round.candidates.some(choice=>sameAssessment(choice.verification,ref))))
        throw invalid('Finish the exploration and seal the selection before reflection.');
    }
  }
  const value = await analyze(transaction.files, evaluation, request, ports, attribute, reflector, outer);
  outsideProject(transaction.files, value.project);
  value.reflectionId = transaction.files.workspaceRecordId(value.project);
  const json=JSON.stringify(value);
  if (Buffer.byteLength(json) > size) throw new CoreError('RESOURCE_LIMIT', 'The reflection exceeds its storage limit.');
  transaction(transaction.files.open(value.project),db=>db.save('reflection',value.reflectionId!,value,0));
  return value;
}

async function analyze(io:ImprovementStorage['files'], evaluation: EvaluationEvidence, request: Request, ports: ReflectionPorts, attribute: Attribute, reflector:Reflector|undefined, outer?: AbortSignal): Promise<ReflectionResult> {
  const timeout = AbortSignal.timeout(90000);
  const signal = outer ? AbortSignal.any([outer, timeout]) : timeout;
  let context: CallContext|undefined;
  let evidence: { id: string; observation: string }[];
  let feedback: string | undefined;
  let execution;
  let result: ReflectionResult;
  if ('verification' in request) {
    const { verification } = request;
    if (request.suggestion && (request.reflectorAgent || request.reflectorModel || request.reflectorEffort || request.reflectorSpeed))
      throw invalid('Choose a submitted reflection or a reflector session.');
    const { plan, run, trial } = evaluation.trialEvidence(verification);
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
    if (attribution.reason) return { ...result, gap: attribution.reason };
    if (!request.suggestion) {
      const profile=selectAgent(plan,{agent:request.reflectorAgent,model:request.reflectorModel,effort:request.reflectorEffort,speed:request.reflectorSpeed});
      if (!note(profile.model)) throw invalid('Select a reflector model.');
      const reader=ports.readAgent?.(request.reflectorAgent??plan.agent);
      const verified=await bindReadSession(io.probe,reader,profile,signal);
      context={...verified,...profile,timeoutMs:plan.trialTimeoutMs,signal};
    }
    evidence = trial.criteria.filter(item => item.status !== 'unconfirmed').map(item => ({
      id: item.criterionId, observation: JSON.stringify({ result: item, outcome: run.comparisons.find(row => row.criterionId === item.criterionId)?.outcome }),
    }));
    if (context) execution = evaluation.reviewEvidence(trial,'trial',context.session.bundleReview);
    feedback = request.feedback;

  } else {
    if (!path.isAbsolute(request.project) || !note(request.model)) throw invalid('Select an absolute workspace and a model.');
    const project = io.projectRoot(request.project);
    outsideProject(io, project);
    const source = ports.assets.sourceIdentity(request, project)!;
    evidence = [{ id: 'correction', observation: ports.assets.correctionText(project, source) }];
    result = { kind: 'reflection', outputVersion: 1, agent: request.agent, project, source, attempts: [] };
    if (!request.suggestion) {
      const agent = ports.readAgent?.(request.agent);
      if (!agent) return { ...result, gap: 'ISOLATED_EXECUTION_UNAVAILABLE' };
      const verified=await bindReadSession(io.probe,agent,request,signal);
      context={...verified,model:request.model,...settings(request),timeoutMs:30000,signal};
    }
  }
  if (!evidence.length) return { ...result, gap: 'NO_CONFIRMED_OBSERVATION' };
  const accept=(value:unknown) => {
    if (!exact(value, ['observation','evidence','hypothesis','nextTest','limitation'])) return;
    const { observation, evidence: id, hypothesis, nextTest, limitation } = value;
    if (!note(observation) || !note(id) || !evidence.some(item => item.id === id) ||
        !note(hypothesis) || !note(nextTest) || !note(limitation)) return;
    return { observation, evidence: id, hypothesis, nextTest, limitation };
  };
  if (request.suggestion) {
    const proposal=accept(request.suggestion);
    if (!proposal) throw invalid('Cite a verified observation and supply a valid reflection.');
    ports.authorize?.({effects:['read'],project:result.project,operation:'reflection.create',details:{
      request,role:'reflector',origin:'current',sessions:0,evidence,
    }});
    return {...result,origin:'current',proposal};
  }
  if (!context || !reflector) throw invalid('Select a reflection source.');
  result.origin='isolated';
  result.reflectorAgent='verification' in request?request.reflectorAgent??result.agent:request.agent;
  ports.authorize?.({effects:['model'],project:result.project,operation:'reflection.create',details:{
    request,agent:result.reflectorAgent,role:'reflector',model:context.model,...settings(context),isolation:context.binding.isolation,agentVersion:context.binding.version,
    timeoutMs:90000,sessions:2,evidence,materials:execution?digest(JSON.stringify(execution)):undefined,
  }});
  const suggestion=await reflector({...context,materials:execution?.files},result.attempts,{
    evidence,trace:execution?.trace,feedback,attribution:result.attribution,alternatives:result.alternatives,
  },accept);
  if (suggestion) result.proposal=accept(suggestion);
  if (!result.proposal) result.gap = result.attempts.at(-1)?.reason ?? 'REFLECTION_UNAVAILABLE';
  return result;
}
