import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { JSON_SCHEMA, load } from 'js-yaml';
import { CoreError } from '@wombat/protocol';
import type { AgentRequest as Request } from '@wombat/protocol';
import type { SkillCaseResult, SkillDiscoveryResult, SkillEvaluation } from '@wombat/protocol';
import { collectFiles, object, scopedPath } from '../../infra/workspace-inventory.js';
import { scanDocument } from '../../infra/markdown.js';
import type { NativeSkill, SkillEvaluationHost, SkillObservation, StaticWorkspaceHost } from '../../hosts/ports.js';
import { assertDataOutside, atomicWrite, dataRoot, digest, readRegular, within } from '../../infra/workspace-files.js';

type EvaluationRequest = Extract<Extract<Request, { method: 'harness' }>['params'], { action: 'skill_evaluate' }>;
type Candidate = { project: string; target: string; baseline: string | null; candidate: string;
  dependencies: { path: string; sha256: string | null }[] };
type Side = { root: string; home: string; discovery: SkillDiscoveryResult; skill?: NativeSkill };

const storageArea = 'skill-evaluations-v1';
const portable = (file: string) => file.split(path.sep).join('/');
const invalid = (message: string) => new CoreError('INVALID_ARGUMENT', message);

function manifest(contents: string): { metadata: Record<string, unknown>; body: string } {
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(contents);
  if (!match) throw invalid('The Skill requires a YAML frontmatter block.');
  let fields: unknown;
  try { fields = load(match[1], { schema: JSON_SCHEMA }); }
  catch { throw invalid('The Skill frontmatter is invalid.'); }
  if (!object(fields)) throw invalid('The Skill frontmatter must contain named fields.');
  return { metadata: fields, body: contents.slice(match[0].length) };
}

function sameDescriptionScope(before: string | null, after: string): boolean {
  if (before === null) return false;
  const a = manifest(before), b = manifest(after);
  const { description: previous, ...original } = a.metadata;
  const { description: current, ...candidate } = b.metadata;
  return previous !== current && a.body === b.body && JSON.stringify(original) === JSON.stringify(candidate);
}

function snapshot(spec: Candidate, inputs: string[], signal?: AbortSignal): Map<string, string> {
  const selected = new Set(inputs);
  for (const dependency of spec.dependencies) {
    if (dependency.sha256 !== null) selected.add(portable(path.relative(spec.project, dependency.path)));
  }
  if (selected.size > 32) throw new CoreError('RESOURCE_LIMIT', 'The Skill snapshot exceeds 32 files.');
  let bytes = 0;
  const files = new Map<string, string>();
  for (const name of selected) {
    if (signal?.aborted) throw new CoreError('CANCELLED', 'Skill verification was cancelled.');
    if (name === portable(spec.target)) throw invalid('The candidate revision already provides the target Skill.');
    if (!name || name.length > 512 || name.includes('\\') || name.split('/').some(part =>
      !part || part === '.' || part === '..' || part === '.git' || part === 'node_modules') ||
      name.split('/').some(part => part.startsWith('.') && !['.claude', '.agents', '.dsh'].includes(part)) ||
      name.split('/').some((part, index, parts) => ['.claude', '.agents', '.dsh'].includes(part) && parts[index + 1] !== 'skills')) {
      throw invalid('Use selected project-relative text files without host configuration, hooks, or hidden files.');
    }
    const target = scopedPath(spec.project, spec.project, name);
    if (!target) throw invalid('A Skill snapshot file escapes the workspace.');
    const { text } = readRegular(target, 128 * 1024);
    const guard = spec.dependencies.find(dependency => dependency.path === target);
    if (guard && guard.sha256 !== digest(text)) throw new CoreError('CHANGE_CONFLICT', 'A Skill dependency changed before the snapshot was read.');
    bytes += Buffer.byteLength(text);
    if (bytes > 512 * 1024) throw new CoreError('RESOURCE_LIMIT', 'The selected Skill snapshot is too large.');
    files.set(name, text);
  }
  return files;
}

function put(root: string, relative: string, text: string): void {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, text, { mode: 0o600, flag: 'wx' });
}

function makeSide(parent: string, label: string, project: string, host: EvaluationRequest['host'], target: string,
  frozen: Map<string, string>, content: string | null, staticHost: StaticWorkspaceHost,
  nativeHost: SkillEvaluationHost | undefined): Side {
  const root = path.join(parent, label, 'workspace'), home = path.join(parent, label, 'host');
  mkdirSync(root, { recursive: true, mode: 0o700 });
  mkdirSync(home, { mode: 0o700 });
  for (const [file, text] of frozen) put(root, file, text);
  if (content !== null) put(root, target, content);
  nativeHost?.prepare(home);

  const scope = { host, project: root, cwd: root };
  const inventory = collectFiles(root);
  const { subjects, sources, roots } = staticHost.skills(inventory, scope, []);
  const file = path.join(root, target);
  const targetSubject = subjects.find(subject => subject.evidence[0]?.source === file);
  const expectedName = path.basename(path.dirname(file));
  const relatedPaths = new Set<string>();
  for (const source of sources) {
    if (source.source === file || !source.text) continue;
    if (path.basename(path.dirname(source.source)) === expectedName) relatedPaths.add(portable(path.relative(root, source.source)));
    else {
      try {
        if (manifest(source.text).metadata.name === expectedName) relatedPaths.add(portable(path.relative(root, source.source)));
      } catch { /* The Check parser reports invalid manifests separately. */ }
    }
  }
  let state: SkillDiscoveryResult['static'] = content === null ? 'absent' :
    targetSubject?.state === 'present' ? 'present' : 'unconfirmed';
  let reason: string | undefined;
  const shadowedDsh = host === 'dsh' && target.startsWith('.agents/') &&
    [...relatedPaths].some(file => file.startsWith('.dsh/skills/'));
  if ((relatedPaths.size && host !== 'dsh') || shadowedDsh) {
    state = 'unconfirmed';
    reason = 'Another visible Skill has the same name.';
  } else if (roots.some(item => item.status === 'partial' || item.status === 'unconfirmed')) {
    state = 'unconfirmed';
    reason = 'Static Skill discovery did not cover the complete selected snapshot.';
  } else if (state === 'unconfirmed') {
    reason = targetSubject?.message ?? 'The target did not have a valid host-native manifest.';
  }
  if (content !== null) {
    const parsed = scanDocument({ source: file, state: 'present', detail: 'Frozen Skill candidate.', text: content });
    for (const link of parsed.links) {
      if (!link.dependency || link.conditional) continue;
      let linked: string | undefined;
      try { linked = scopedPath(root, path.dirname(file), decodeURIComponent(link.target.split('#')[0])); }
      catch { /* An invalid encoding cannot identify a local dependency. */ }
      if (!linked || inventory.reference(linked).state !== 'present') {
        state = 'unconfirmed';
        reason = 'A required local Skill reference is missing from the selected snapshot.';
      }
    }
  }
  if (within(project, root)) throw invalid('The evaluation workspace must be isolated from the original project.');
  return { root, home, discovery: { static: state, native: 'unconfirmed', sha256: content === null ? null : digest(content),
    relatedPaths: [...relatedPaths].slice(0, 32), ...(reason ? { reason } : {}) } };
}

async function nativeDiscovery(side: Side, target: string, host: SkillEvaluationHost, signal: AbortSignal): Promise<void> {
  try {
    const native = await host.list(side.home, side.root, signal);
    const anchoredPath = path.join(side.root, target);
    const name = path.basename(path.dirname(anchoredPath));
    const matches = native.skills.filter(item => item.path === anchoredPath);
    const shadowed = native.skills.filter(item => item.enabled && item.name === name && item.path !== anchoredPath);
    const supported = !native.parseErrors && !shadowed.length && matches.length <= 1;
    if (supported && matches[0]?.enabled && matches[0].name === name && side.discovery.static === 'present') {
      side.skill = matches[0];
      side.discovery.native = 'present';
    } else if (supported && !matches.length && side.discovery.static !== 'unconfirmed') {
      side.discovery.native = 'absent';
    } else {
      side.discovery.reason ??= 'The host did not uniquely confirm the expected Skill discovery.';
      for (const item of shadowed) {
        if (side.discovery.relatedPaths.length >= 32) break;
        if (within(side.root, item.path)) side.discovery.relatedPaths.push(portable(path.relative(side.root, item.path)));
      }
    }
  } catch (error) {
    if (signal.aborted || !(error instanceof CoreError)) throw error;
    side.discovery.reason ??= error.code;
  }
}

function classify(kind: 'positive' | 'negative' | 'explicit', observation: SkillObservation): SkillCaseResult {
  const outcome = observation.evidence === 'native_read' ?
    kind === 'explicit' ? 'explicit_load' : kind === 'positive' ? 'correct_trigger' : 'false_trigger' :
    observation.evidence === 'complete_observation' ?
      kind === 'positive' ? 'missed_trigger' : 'correct_non_trigger' : 'unconfirmed';
  return { outcome, ...observation };
}

export async function evaluateSkill(request: EvaluationRequest, spec: Candidate, staticHost: StaticWorkspaceHost,
  nativeHost: SkillEvaluationHost | undefined, callerSignal?: AbortSignal,single = false): Promise<SkillEvaluation> {
  const target = portable(spec.target);
  if (!staticHost.directories(request.host).some(root => target.startsWith(root + '/'))) {
    throw invalid('The candidate is not in the selected host’s native Skill layout.');
  }
  const cases = request.cases ?? [];
  if (new Set(cases.map(item => item.id)).size !== cases.length || cases.some(item => !item.id.trim() || !item.prompt.trim())) {
    throw invalid('Supply distinct nonempty case IDs and prompts.');
  }
  const natural = cases.filter(item => item.kind !== 'explicit');
  if (new Set(natural.map(item => digest(item.prompt.trim()))).size !== natural.length) {
    throw invalid('Use distinct prompts for natural activation and holdout cases.');
  }
  if (cases.length && (!request.model?.trim() || /[\x00-\x1f\x7f]/.test(request.model))) {
    throw invalid('Choose the fixed model for this Skill evaluation.');
  }
  if (request.descriptionOnly && !sameDescriptionScope(spec.baseline, spec.candidate)) {
    throw invalid('Description-only evaluation requires an existing Skill and a change limited to its description.');
  }

  assertDataOutside(spec.project, storageArea);
  const frozen = snapshot(spec, request.files ?? [], callerSignal);
  const evaluationId = randomUUID();
  const reportPath = path.join(dataRoot(storageArea), evaluationId + '.json');
  const directory = realpathSync(mkdtempSync(path.join(realpathSync(tmpdir()), 'wombat-skill-eval-')));
  const deadline = AbortSignal.timeout(request.timeoutMs ?? 120000);
  const signal = callerSignal ? AbortSignal.any([callerSignal, deadline]) : deadline;
  try {
    const baseline = makeSide(directory, 'baseline', spec.project, request.host, target, frozen, spec.baseline, staticHost, nativeHost);
    const candidate = makeSide(directory, 'candidate', spec.project, request.host, target, frozen, spec.candidate, staticHost, nativeHost);
    let hostVersion: string | undefined;
    if (nativeHost) {
      try {
        hostVersion = await nativeHost.version(candidate.home, candidate.root, signal);
        await nativeDiscovery(baseline, target, nativeHost, signal);
        await nativeDiscovery(candidate, target, nativeHost, signal);
      } catch (error) {
        if (callerSignal?.aborted || !(error instanceof CoreError)) throw error;
        baseline.discovery.reason ??= deadline.aborted ? 'Evaluation deadline exceeded.' : error.code;
        candidate.discovery.reason ??= baseline.discovery.reason;
      }
    } else {
      baseline.discovery.reason ??= 'Native runtime discovery is unavailable for this host.';
      candidate.discovery.reason ??= 'Native runtime discovery is unavailable for this host.';
    }
    const result: SkillEvaluation = { kind: 'skill_evaluation',project:spec.project, evaluationId, changeId: request.changeId, revision: request.revision,
      host: request.host, ...(hostVersion ? { hostVersion } : {}), ...(request.model ? { model: request.model } : {}),
      reportPath, target, staticOnly: cases.length === 0 || !hostVersion ||
        [baseline, candidate].every(side => side.discovery.native === 'unconfirmed'),
      descriptionOnly: request.descriptionOnly ?? false,
      inputs: Array.from(frozen, ([name, text]) => ({ path: name, sha256: digest(text) })),
      baseline: baseline.discovery, candidate: candidate.discovery, cases: [] };
    const persist = () => atomicWrite(reportPath, JSON.stringify(result), 0o600);
    persist();
    for (const task of cases) {
      if (callerSignal?.aborted) throw new CoreError('CANCELLED', 'Skill verification was cancelled.');
      const observe = async (side: Side, text: string | null): Promise<SkillCaseResult> => {
        let observation: SkillObservation;
        if (deadline.aborted || !hostVersion || !nativeHost || side.discovery.native === 'unconfirmed') {
          observation = { evidence: 'unavailable', reason: deadline.aborted ? 'Evaluation deadline exceeded.' :
            side.discovery.reason ?? 'Native trigger observation is unavailable.' };
        } else {
          try { observation = await nativeHost.observe(side.home, side.root, request.model!, side.skill, text, task, signal); }
          catch (error) {
            if (callerSignal?.aborted || !(error instanceof CoreError)) throw error;
            observation = { evidence: 'unavailable', reason: deadline.aborted ? 'Evaluation deadline exceeded.' : error.code };
          }
        }
        return classify(task.kind, observation);
      };
      const pending = classify(task.kind, { evidence: 'unavailable', reason: 'The variant has not completed.' });
      const pair = { id: task.id, promptSha256: digest(task.prompt), kind: task.kind, ...(task.split ? { split: task.split } : {}),
        baseline: pending, candidate: pending };
      result.cases.push(pair);
      persist();
      pair.baseline = await observe(baseline, spec.baseline);
      persist();
      pair.candidate = single ? pair.baseline : await observe(candidate, spec.candidate);
      persist();
    }
    result.stats=skillStats(result.cases);
    result.completed=true;
    persist();
    return result;
  } finally { rmSync(directory, { recursive: true, force: true, maxRetries: 3 }); }
}

export { evaluationAction, requireVerifiedChange, recordedRun } from './task-run.js';
export { openExploration } from './exploration-record.js';
export { advise, exact, note } from './roles.js';
export { correctionText, reflect, reviewReflection } from './reflection.js';
export { verifyHost, verifyWorkspace, referencedBaseline, type EvaluationPorts } from './task-plan.js';
export { baselineSnapshot, validateCriterion, sourceIdentity, baselineKey } from './task-plan.js';
export { trialEvidence, contrastTrials } from './evidence.js';
export { collectInputs,safeFile,withProbeDirectory } from './task-files.js';
export { caseAction, caseSnapshot, caseHealth, skillRecord } from './case-store.js';
export { draftCase } from './case-draft.js';
export { compare } from './judgement.js';
export { readEvaluation, alive, validLease, uuid, type Lease } from './records.js';
export { overlay, fingerprints, verifiedOverlay } from './overlay.js';
export { artifactsIntact, reviewText, outsideProject } from './task-files.js';

export function skillStats(cases:SkillEvaluation['cases']):NonNullable<SkillEvaluation['stats']> {
  const stats:NonNullable<SkillEvaluation['stats']>=[];
  for (const split of ['development','holdout'] as const) {
    for (const side of ['baseline','candidate'] as const) {
      const outcomes=cases.filter(c=>(c.split??'development')===split).map(c=>c[side].outcome);
      const count=(value:string)=>outcomes.filter(o=>o===value).length;
      stats.push({split,side,hits:count('correct_trigger'),misses:count('missed_trigger'),falseTriggers:count('false_trigger'),
        correctNegatives:count('correct_non_trigger'),explicitLoads:count('explicit_load'),unconfirmed:count('unconfirmed')});
    }
  }
  return stats;
}
export { openSuite, saveSuite } from './suite-record.js';
