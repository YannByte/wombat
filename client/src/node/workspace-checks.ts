import { randomUUID } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { CoreError } from '../errors.js';
import type { Request } from '../generated/agent-request.js';
import { validate as validateRequest } from '../generated/validate-agent-request.js';
import { validate as validateResult } from '../generated/validate-harness-response.js';
import type { CheckResult, Finding } from '../generated/harness-response.js';
import { assertDataOutside, atomicWrite, dataRoot, readRegular, within } from './workspace-files.js';
import { proposeChange } from './workspace-changes.js';
import { collectFiles, evidence, object, lineAt, scopedPath } from './checks/facts.js';
import type { Files, Scope, Subject, Host, Source } from './checks/facts.js';
import { catalog, evaluate, isRule } from './checks/rules.js';
import { commandSubject, scanDocument } from './checks/references.js';
import { configuration, definition, instructionSubjects, nativeImports, observedTask, skills } from './checks/host.js';

type Action = Extract<Request, { method: 'harness' }>['params'];
type Check = Extract<Action, { action: 'check' }>;
type Recheck = Extract<Action, { action: 'recheck' }>;
type Saved = { version: 1; query: Check; result: CheckResult };
const limit = 180;
const invalid = (message: string) => new CoreError('INVALID_ARGUMENT', message);

function normalize(query: Check): Check {
  const { project, cwd: requested, configurationHosts = ['codex'], hostVersions = {} } = query;
  if (!path.isAbsolute(project)) throw invalid('The project must be an absolute directory.');
  let root: string, cwd: string;
  try {
    root = realpathSync(project);
    cwd = realpathSync(path.resolve(root, requested ?? '.'));
    if (!within(root, cwd) || !lstatSync(root).isDirectory() || !lstatSync(cwd).isDirectory()) throw invalid('Out of scope.');
  } catch { throw invalid('The project and working directory must be readable, and the working directory must be in the project.'); }
  const extras = [query.evidenceFile, ...query.requiredInstructions ?? [], ...query.generatedTargets ?? [],
    ...Object.values(query.task ?? {}), ...Object.values(hostVersions)];
  if (extras.some(value => value !== undefined && (!value || value.length > 256 || /[\x00-\x1f\x7f]/.test(value)))) {
    throw invalid('Invalid workspace check scope or task selector.');
  }
  if (!configurationHosts.length || new Set(configurationHosts).size !== configurationHosts.length ||
      query.rules?.some(rule => !isRule(rule))) throw invalid('Choose known hosts and rules.');
  const selectedFile = query.evidenceFile && scopedPath(root, root, query.evidenceFile);
  if (query.evidenceFile && !selectedFile) throw invalid('The observation file must be inside the selected project.');
  return { ...query, project: root, cwd, configurationHosts, hostVersions };
}

function checkHost(files: Files, scope: Scope, query: Check): Subject[] {
  const config = configuration(files, scope);
  const discovery = instructionSubjects(files, scope, query.requiredInstructions ?? [], config);
  const imports = nativeImports(files, scope, discovery.instructions);
  const manifests = skills(files, scope);
  const findings = [...config.subjects, ...discovery.subjects, ...imports.subjects, ...manifests.subjects];
  const generated = new Set(query.generatedTargets ?? []);
  const docs = new Map<string, Source>([...imports.sources, ...manifests.sources].map(source => [source.source, source]));
  const skillRoots = new Set(manifests.sources.map(file => file.source));
  for (const [location, file] of docs) {
    if (docs.size > 96) break;
    const parsed = scanDocument(file);
    const guards = [...config.records.map(record => record.source), ...imports.sources, ...manifests.sources]
      .filter(source => source !== file && source.fingerprint);
    for (const command of parsed.commands.slice(0, 64)) {
      findings.push(commandSubject(files, scope, file, command, { rule: 'workflow.entry', generated, guardFiles: guards }));
    }
    for (const link of parsed.links.slice(0, 48)) {
      const value = link.target.split('#')[0]!;
      if (!value || /^[a-z]+:/i.test(value)) continue;
      const target = scopedPath(scope.project, path.dirname(location), value);
      const observed = target ? files.file(target) : undefined;
      if (skillRoots.has(location)) {
        const generatedTarget = generated.has(value) || target && generated.has(path.relative(scope.project, target).split(path.sep).join('/'));
        const state = generatedTarget || !observed ? 'unknown' : observed.state;
        const item = definition('skill.reference', file, state,
          state === 'missing' ? `Required local Skill reference "${value}" is absent.` :
            state === 'present' ? 'The required local Skill reference exists.' : 'The Skill reference is unconfirmed.',
          link.locator, lineAt(file.text ?? '', link.offset));
        if (observed) item.evidence.push(evidence(observed));
        findings.push(item);
      }
      if (observed?.text && /\.md$/i.test(value)) docs.set(observed.source, observed);
    }
  }
  for (const hook of config.hooks) {
    const line = lineAt(hook.source.text ?? '', hook.offset);
    findings.push(definition('hook.definition', hook.source, !hook.supported ? 'unknown' : hook.valid ? 'present' : 'invalid',
      !hook.supported ? 'This hook event is unconfirmed for the selected host.' :
        hook.valid ? 'The hook event, matcher and handler are structurally valid.' :
        'The hook event, matcher or handler has an invalid declaration.', hook.name, line));
    if (!hook.supported || !hook.valid) {
      findings.push({ ...definition('hook.target', hook.source, 'unknown', 'The target depends on an unconfirmed hook declaration.', hook.name, line),
        cause: hook.source.source + '#' + hook.name });
    } else if (hook.command) {
      // Codex command hooks use the session cwd. Claude can move directories after startup.
      const match = scope.host === 'claude-code'
        ? /^(?<prefix>(?:bash |sh |node |python3 )?)"?\$(?:\{CLAUDE_PROJECT_DIR\}|CLAUDE_PROJECT_DIR)\//.exec(hook.command)
        : null;
      const input = match ? (match.groups?.prefix ?? '') + './' + hook.command.slice(match[0].length).replace(/"(?=\s|$)/, '') : hook.command;
      const knownCwd = Boolean(match) || scope.host === 'codex' || hook.name.split('/')[0] === 'SessionStart';
      findings.push(commandSubject(files, scope, hook.source, {
        command: input, knownCwd, offset: hook.offset, locator: hook.name,
      }, { rule: 'hook.target', generated, cwd: match ? scope.project : scope.cwd }));
    }
  }
  if (query.task) {
    findings.push(...observedTask(files, scope, config.hooks, config.records, query.task,
      query.evidenceFile ? scopedPath(scope.project, scope.project, query.evidenceFile) : undefined));
  }
  return findings;
}

function checked(query: Check, signal?: AbortSignal, persistFixes = true): CheckResult {
  const { project, cwd = project, configurationHosts = ['codex'], hostVersions = {} } = query;
  const hosts = configurationHosts as Host[];
  const requested = new Set(query.rules ?? Object.keys(catalog));
  const files = collectFiles(project, signal);
  const findings: Finding[] = [];
  let truncated = false;
  for (const host of hosts) {
    const hostVersion = hostVersions[host];
    const scope = { project, cwd, host, hostVersion };
    const accepted = !hostVersion || (host === 'codex'
      ? /^0\.172\.\d+(?:[-+].+)?$/.test(hostVersion)
      : /^2\.1\.\d+(?:[-+].+)?$/.test(hostVersion));
    const selected = checkHost(files, scope, query).filter(item => requested.has(item.rule)).map(item => {
      if (accepted || ['workflow.entry', 'config.structure', 'skill.reference'].includes(item.rule)) return item;
      return { ...item, state: 'unknown' as const, edit: undefined, message: 'This host version has not been qualified for the rule.' };
    });
    for (const rule of requested) {
      if (selected.some(item => item.rule === rule) || !isRule(rule)) continue;
      if (catalog[rule].scope === 'task' && !query.rules?.includes(rule)) continue;
      selected.push({ rule, identity: 'scope', state: 'irrelevant', message: 'The selected scope has no applicable subject.', evidence: [] });
    }
    const causeIds = new Map<string, string>();
    for (const subject of selected) {
      if (signal?.aborted) throw new CoreError('CANCELLED', 'Cancelled');
      if (findings.length >= limit) { truncated = true; break; }
      const finding = evaluate(scope, subject);
      if (subject.cause) finding.causedBy = causeIds.get(subject.cause) ?? subject.cause;
      if ((subject.rule === 'config.structure' || subject.rule === 'hook.definition') && !causeIds.has(subject.identity)) {
        causeIds.set(subject.identity, finding.id);
      }
      const edit = subject.edit;
      if (edit?.file.text !== undefined && persistFixes && finding.status === 'issue') {
        const before = edit.file.text;
        const after = before.slice(0, edit.start) + edit.replacement + before.slice(edit.end);
        const guards = [...new Map(edit.guards.filter(source => source.fingerprint && source.source !== edit.file.source)
          .map(source => [source.source, { path: source.source, sha256: source.fingerprint! }])).values()];
        try {
          finding.changeId = proposeChange({ project, path: edit.file.source, before, after, origin: 'check', guards }).changeId;
        } catch (error) {
          if (!(error instanceof CoreError) || !['WORKSPACE_CONFLICT', 'CHANGE_CONFLICT', 'WORKSPACE_BUSY'].includes(error.code)) throw error;
          finding.message += ' The workspace changed before a repair could be saved.';
        }
      }
      findings.push(finding);
    }
  }
  return { outputVersion: 2, kind: 'check', checkId: randomUUID(), project, cwd, configurationHosts: hosts, hostVersions,
    capabilities: hosts.map(host => ({ host, discovery: true,
      loadObservation: host === 'codex' && process.platform === 'darwin' && process.arch === 'arm64',
      isolatedExecution: host === 'codex' && process.platform === 'darwin' && process.arch === 'arm64' })),
    truncated: truncated || files.exhausted(), findings,
  };
}

function checkPath(id: string): string {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) throw invalid('Invalid check identifier.');
  return path.join(dataRoot('checks-v1'), id + '.json');
}
function persist(query: Check, result: CheckResult): CheckResult {
  const file = checkPath(result.checkId);
  if (within(result.project, file)) throw invalid('Wombat data must be outside the inspected project.');
  atomicWrite(file, JSON.stringify({ version: 1, query, result } satisfies Saved), 0o600);
  return result;
}
export function checkWorkspace(request: Check | Recheck, signal?: AbortSignal): CheckResult {
  if (request.action === 'check') {
    const query = normalize(request);
    assertDataOutside(query.project, 'checks-v1');
    return persist(query, checked(query, signal));
  }
  const file = checkPath(request.checkId);
  if (!lstatSync(file, { throwIfNoEntry: false })) throw new CoreError('CHECK_NOT_FOUND', 'Check record not found.');
  const record: unknown = JSON.parse(readRegular(file, 3 * 1024 * 1024).text);
  const original = object(record) ? { method: 'harness', params: record.query } : null;
  if (!object(record) || record.version !== 1 || !validateRequest(original) || original.params.action !== 'check' ||
      !validateResult(record.result) || record.result.kind !== 'check' || record.result.checkId !== request.checkId) {
    throw new CoreError('CHECK_CONFLICT', 'Unsupported check record.');
  }
  const past: Saved = { version: 1, query: original.params, result: record.result };
  const originals = request.findingId ? past.result.findings.filter(item => item.id === request.findingId) : past.result.findings;
  if (request.findingId && !originals.length) throw new CoreError('FINDING_NOT_FOUND', 'Finding does not belong to the selected check.');
  let query: Check | undefined;
  try { query = normalize(past.query); }
  catch (error) { if (!(error instanceof CoreError && error.code === 'INVALID_ARGUMENT')) throw error; }
  if (!query || query.project !== past.query.project || query.cwd !== past.query.cwd) {
    return persist(past.query, { ...past.result, checkId: randomUUID(), previousCheckId: request.checkId,
      findings: originals.map(prior => ({ ...prior, changeId: undefined, status: 'unconfirmed',
        correspondence: 'scope_changed', message: 'The original workspace scope changed.' })),
    });
  }
  const next = checked(query, signal);
  const byId = new Map(next.findings.map(item => [item.id, item]));
  const result = originals.map((prior): Finding => {
    const match = byId.get(prior.id);
    byId.delete(prior.id);
    if (!isRule(prior.rule) || catalog[prior.rule].revision !== prior.revision) {
      return { ...prior, changeId: undefined, status: 'unconfirmed', correspondence: 'revision_changed', message: 'The original rule revision changed.' };
    }
    if (match) {
      const family = (item: Finding) => JSON.stringify([item.host, item.rule, item.subject.slice(0, item.subject.lastIndexOf('/'))]);
      const sameFamily = (item: Finding) => family(item) === family(prior);
      if (past.result.findings.filter(sameFamily).length === next.findings.filter(sameFamily).length) {
        return { ...match, correspondence: 'matched' };
      }
      return { ...prior, changeId: undefined, status: 'unconfirmed', correspondence: 'unmatched',
        message: 'The reference set changed. The original subject cannot be identified by its position alone.' };
    }
    const alternatives = next.findings.filter(item => item.rule === prior.rule && item.host === prior.host &&
      item.subject !== 'scope' && item.subject.split('#')[0] === prior.subject.split('#')[0]);
    return { ...prior, changeId: undefined, status: 'unconfirmed',
      correspondence: alternatives.length || next.truncated ? 'unmatched' : 'removed',
      message: 'The original subject could not be matched to fresh evidence.',
    };
  });
  if (!request.findingId) for (const item of byId.values()) result.push({ ...item, correspondence: 'new' });
  return persist(query, { ...next, previousCheckId: request.checkId, findings: result.slice(0, limit),
    truncated: next.truncated || result.length > limit });
}
