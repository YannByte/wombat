import { realpathSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { CoreError, validateHarnessResult } from '@wombat/protocol';
import { object } from '../../infra/workspace-inventory.js';
import { sameTrial } from './exploration-record.js';
import type { Attribution, AgentRequest, EvaluationPlan, ReflectionResult } from '@wombat/protocol';
import { atomicWrite, dataRoot, digest, readRegular } from '../../infra/workspace-files.js';
import { advise, exact, note, type RoleContext } from './roles.js';
import { trialEvidence } from './evidence.js';
import { invalid, replan, uuid } from './records.js';
import { outsideProject, safeFile, withProbeDirectory } from './task-files.js';
import { sourceIdentity, verifyHost, type EvaluationPorts } from './task-plan.js';

type Request = Extract<AgentRequest['params'], { action: 'reflection' }>;

export function correctionText(project: string, source: NonNullable<EvaluationPlan['source']>): string {
  const { text } = readRegular(path.join(project, safeFile(source.path)), 1024 * 1024);
  if (digest(text) !== source.sha256) throw replan();
  const selected = source.line ? text.split(/\r?\n/)[source.line - 1] : text;
  if (!selected?.trim() || Buffer.byteLength(selected) > 4096) throw invalid('Select a nonempty correction of up to 4096 bytes.');
  return selected;
}

const area = 'reflections-v1';
const size = 1024 * 1024;

export function reviewReflection(id: string): ReflectionResult {
  if (!uuid.test(id)) throw invalid('Invalid reflection identifier.');
  let record: unknown;
  try { record = JSON.parse(readRegular(path.join(dataRoot(area, false), id + '.json'), size).text); }
  catch { throw invalid('The reflection could not be read.'); }
  if (!object(record) || record.version !== 1 || digest(JSON.stringify(record.value)) !== record.sha256 ||
      !validateHarnessResult(record.value) || !object(record.value) || record.value.kind !== 'reflection' ||
      record.value.reflectionId !== id) throw new CoreError('INVALID_RECORD', 'Unsupported or damaged reflection.');
  return record.value as ReflectionResult;
}

type Attribute = (ref: Attribution['candidate'], feedback?: string) => Attribution;

export async function reflect(request: Request, ports: EvaluationPorts, attribute: Attribute, outer?: AbortSignal) {
  const value = await analyze(request, ports, attribute, outer);
  outsideProject(value.project);
  value.reflectionId = randomUUID();
  const json = JSON.stringify({ version: 1, value, sha256: digest(JSON.stringify(value)) });
  if (Buffer.byteLength(json) > size) throw new CoreError('RESOURCE_LIMIT', 'The reflection exceeds its storage limit.');
  atomicWrite(path.join(dataRoot(area), value.reflectionId + '.json'), json, 0o600);
  return value;
}

async function analyze(request: Request, ports: EvaluationPorts, attribute: Attribute, outer?: AbortSignal): Promise<ReflectionResult> {
  const timeout = AbortSignal.timeout(90000);
  const signal = outer ? AbortSignal.any([outer, timeout]) : timeout;
  let context: RoleContext;
  let evidence: { id: string; observation: string }[];
  let feedback: string | undefined;
  let result: ReflectionResult;
  if ('verification' in request) {
    const { verification } = request;
    const { plan, run, trial } = trialEvidence(verification);
    const attribution = attribute(verification, request.feedback);
    const seen = new Set([verification.trialId]);
    const alternatives = request.alternatives?.map(ref => {
      const other = attribute(ref);
      if (!attribution.baseline || !sameTrial(other.baseline, attribution.baseline) || seen.has(ref.trialId)) {
        throw invalid('Select distinct alternatives compared against the same baseline trial.');
      }
      seen.add(ref.trialId);
      return other;
    });
    result = { kind: 'reflection', outputVersion: 1, host: plan.host, project: plan.project, verification, attribution, alternatives, attempts: [] };
    if (attribution.reason) return { ...result, gap: attribution.reason };
    context = { ...await verifyHost(plan, ports, signal), model: plan.model, timeoutMs: plan.trialTimeoutMs, signal };
    evidence = trial.criteria.filter(item => item.status !== 'unconfirmed').map(item => ({
      id: item.criterionId, observation: JSON.stringify({ result: item, outcome: run.comparisons.find(row => row.criterionId === item.criterionId)?.outcome }),
    }));
    feedback = request.feedback;

  } else {
    if (!path.isAbsolute(request.project) || !note(request.model)) throw invalid('Select an absolute workspace and a model.');
    const project = realpathSync(request.project);
    outsideProject(project);
    const source = sourceIdentity(request, project)!;
    evidence = [{ id: 'correction', observation: correctionText(project, source) }];
    result = { kind: 'reflection', outputVersion: 1, host: request.host, project, source, attempts: [] };
    const host = ports.host(request.host);
    if (!host) return { ...result, gap: 'ISOLATED_EXECUTION_UNAVAILABLE' };
    const binding = await withProbeDirectory((home, cwd) => host.bind(home, cwd, request.model, signal));
    context = { host, binding, model: request.model, timeoutMs: 30000, signal };
  }
  if (!evidence.length) return { ...result, gap: 'NO_CONFIRMED_OBSERVATION' };
  result.proposal = await advise(context, result.attempts, 'reflector', { evidence, feedback, attribution: result.attribution, alternatives: result.alternatives },
    'Return exactly observation (supported fact or requested convention), evidence (one supplied ID), hypothesis (possible cause), nextTest and limitation. Each is a single line up to 512 characters. Do not infer causality or user approval.',
    value => {
      if (!exact(value, ['observation','evidence','hypothesis','nextTest','limitation'])) return;
      const { observation, evidence: id, hypothesis, nextTest, limitation } = value;
      if (!note(observation) || !note(id) || !evidence.some(item => item.id === id) ||
          !note(hypothesis) || !note(nextTest) || !note(limitation)) return;
      return { observation, evidence: id, hypothesis, nextTest, limitation };
    });
  if (!result.proposal) result.gap = result.attempts.at(-1)?.reason ?? 'REFLECTION_UNAVAILABLE';
  return result;
}
