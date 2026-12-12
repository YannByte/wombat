import { randomUUID } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { CoreError } from '@wombat/protocol';
import type { AgentRequest as Request } from '@wombat/protocol';
import type { CheckResult, Finding } from '@wombat/protocol';
import { assertDataOutside, within } from '../../infra/workspace-files.js';
import { actionable, checkFindings, readCheck, saveCheck } from './records.js';
import { collectFiles, definition, evidence, lineAt, object, scopedPath } from '../../infra/workspace-inventory.js';
import type { Files, Scope, Subject, Host, Source } from '../../infra/workspace-inventory.js';
import { catalog, evaluate, isRule } from './rules.js';
import { commandSubject } from './commands.js';
import { scanDocument } from '../../infra/markdown.js';
import type { StaticWorkspaceHost } from '../../hosts/ports.js';

export { supportsRepair,readCheck } from './records.js';

type Action = Extract<Request, { method: 'harness' }>['params'];
type Check = Extract<Action, { action: 'check' }>;
type Recheck = Extract<Action, { action: 'recheck' }>;
type Repair = { project: string; path: string; before: string; after: string; goal: string;
  guards: { path: string; sha256: string }[]; checkEvidence: { checkId: string; findingId: string } };
type CheckPorts = { host: StaticWorkspaceHost; createRepair(edit: Repair): string };
type Coverage = NonNullable<CheckResult['coverage']>;
type Find = Extract<Action, { action: 'check_findings' }>;
const invalid = (message: string) => new CoreError('INVALID_ARGUMENT', message);

function normalize(query: Check): Check {
  const { project, cwd: requested, configurationHosts, hostVersions = {} } = query;
  if (!path.isAbsolute(project)) throw invalid('The project must be an absolute directory.');
  let root: string, cwd: string;
  try {
    root = realpathSync(project);
    cwd = realpathSync(path.resolve(root, requested ?? '.'));
    if (!within(root, cwd) || !lstatSync(root).isDirectory() || !lstatSync(cwd).isDirectory()) throw invalid('Out of scope.');
  } catch { throw invalid('The project and working directory must be readable, and the working directory must be in the project.'); }
  const extras = [query.evidenceFile, ...query.requiredInstructions ?? [], ...query.generatedTargets ?? [], ...query.sourceSkillRoots ?? [],
    ...Object.values(query.task ?? {}), ...Object.values(hostVersions)];
  if (extras.some(value => value !== undefined && (!value || value.length > 256 || /[\x00-\x1f\x7f]/.test(value)))) {
    throw invalid('Invalid workspace check scope or task selector.');
  }
  if ((configurationHosts && (!configurationHosts.length || new Set(configurationHosts).size !== configurationHosts.length)) ||
      query.rules?.some(rule => !isRule(rule))) throw invalid('Choose known hosts and rules.');
  const selectedFile = query.evidenceFile && scopedPath(root, root, query.evidenceFile);
  if (query.evidenceFile && !selectedFile) throw invalid('The observation file must be inside the selected project.');
  if (query.sourceSkillRoots?.some(value => !scopedPath(root, root, value))) {
    throw invalid('Source Skill roots must be relative paths inside the selected project.');
  }
  return { ...query, project: root, cwd, configurationHosts, hostVersions };
}

type Scan = { roots: Coverage['skillRoots']; documents: Set<string>; navigation: Set<string>; limits: Set<string> };
function packagedPrompts(files: Files, project: string, data: unknown, scan: Scan): Source[] {
  if (!object(data) || !Array.isArray(data.files) || !data.files.some(entry => entry === 'prompts' || entry === './prompts')) return [];
  const directories = [path.join(project, 'prompts')];
  const documents: Source[] = [];
  for (const directory of directories) {
    const inventory = files.list(directory);
    if (!inventory?.complete) scan.limits.add('A packaged prompt directory could not be listed completely.');
    for (const entry of inventory?.directories ?? []) directories.push(path.join(directory, entry));
    for (const entry of (inventory?.files ?? []).filter(name => /\.md$/i.test(name)).sort()) {
      const prompt = files.file(path.join(directory, entry));
      if (prompt.text !== undefined) documents.push(prompt);
    }
  }
  return documents;
}

function checkHost(files: Files, scope: Scope, query: Check, sourceRoots: string[], scan: Scan, host: StaticWorkspaceHost): Subject[] {
  const config = host.configuration(files, scope);
  const discovery = host.instructions(files, scope, query.requiredInstructions ?? [], config);
  const imports = host.imports(files, scope, discovery.instructions);
  const manifests = host.skills(files, scope, sourceRoots);
  scan.roots.push(...manifests.roots);
  if (manifests.roots.some(root => root.status === 'partial')) scan.limits.add('A Skill directory could not be listed completely.');
  const findings = [...config.subjects, ...discovery.subjects, ...imports.subjects, ...manifests.subjects];
  const manifest = files.file(path.join(scope.project, 'package.json'));
  const packageData = files.json(manifest);
  if (scope.host === 'dsh') findings.push(...host.checkDshBundle(files, scope.project, manifest, packageData));
  const scripts = object(packageData) ? packageData.scripts : undefined;
  if (object(scripts) && Object.hasOwn(scripts, 'check')) {
    const valid = typeof scripts.check === 'string' && Boolean(scripts.check.trim());
    const offset = manifest.text?.search(/"check"\s*:/) ?? -1;
    findings.push(definition('workflow.entry', manifest, valid ? 'present' : 'invalid',
      valid ? 'Package script "check" is declared.' : 'Package script "check" must be a nonempty command.',
      'scripts.check', offset >= 0 ? lineAt(manifest.text ?? '', offset) : undefined));
  }
  const generated = new Set(query.generatedTargets ?? []);
  type Document = { file: Source; parent?: Document };
  const ancestorsOf = (document: Document, max?: number): Source[] => {
    const ancestors: Source[] = [];
    for (let node = document.parent; node; node = node.parent) {
      if (max !== undefined && ancestors.length === max) break;
      ancestors.push(node.file);
    }
    return ancestors;
  };
  const visited = new Set<string>();
  const guards = [...config.records.map(record => record.source), ...imports.sources, ...manifests.sources];
  const traverse = (roots: Source[], skill: boolean) => {
    const queue: Document[] = roots.map(file => ({ file }));
    const discovered = new Set(roots.map(file => file.source));
    for (const document of queue) {
      const { file } = document;
      files.checkCancellation();
      if (visited.has(file.source)) continue;
      visited.add(file.source);
      scan.documents.add(file.source);
      const parsed = scanDocument(file);
      if (parsed.commands.length) {
        const guardFiles = [...ancestorsOf(document), ...guards];
        for (const command of parsed.commands) {
          findings.push(commandSubject(files, scope, file, command, { rule: 'workflow.entry', generated, guardFiles }));
        }
      }
      for (const link of parsed.links) {
        const raw = link.target.split('#')[0]!;
        let target: string | undefined;
        let value = raw;
        try {
          value = decodeURIComponent(raw);
          if (!value.includes('\\')) target = scopedPath(scope.project, path.dirname(file.source), value);
        } catch { /* Invalid percent encoding has no safe local target. */ }
        const generatedTarget = generated.has(value) || Boolean(target && generated.has(path.relative(scope.project, target).split(path.sep).join('/')));
        const observed = target && !generatedTarget ? files.reference(target) : undefined;
        const markdown = /\.md$/i.test(value);
        if (!link.dependency && markdown && observed?.text !== undefined) scan.navigation.add(observed.source);
        const expandable = Boolean(link.dependency && markdown && observed?.text !== undefined && !discovered.has(observed.source) && !visited.has(observed.source));
        if (skill) {
          const state = generatedTarget || !observed || (link.conditional && observed.state === 'missing') ? 'unknown' : observed.state;
          const item = definition('skill.reference', file, state,
            generatedTarget ? 'The reference target is expected to be generated.' :
                state === 'missing' ? `Local Skill reference "${value}" is absent.` :
                  state === 'present' ? observed?.directory ? 'The local Skill reference points to a directory.' : 'The local Skill reference exists.' :
                    link.conditional && observed?.state === 'missing' ? 'The reference is conditional and its target is absent.' : 'The Skill reference is unconfirmed.',
            link.locator, lineAt(file.text ?? '', link.offset));
          if (observed) item.evidence.push(evidence(observed));
          item.evidence.push(...ancestorsOf(document, 10).map(ancestor => ({ ...evidence(ancestor), detail: 'Ancestor in the Markdown reference chain.' })));
          findings.push(item);
        }
        if (expandable && observed) {
          discovered.add(observed.source);
          queue.push({ file: observed, parent: document });
        }
      }
    }
  };
  traverse(manifests.sources, true);
  traverse(imports.sources, false);
  traverse(packagedPrompts(files, scope.project, packageData, scan), false);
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
    findings.push(...host.observe(files, scope, config.hooks, config.records, query.task,
      query.evidenceFile ? scopedPath(scope.project, scope.project, query.evidenceFile) : undefined));
  }
  return findings;
}

function checked(query: Check, ports: CheckPorts, signal?: AbortSignal): CheckResult {
  const { project, cwd = project, configurationHosts, hostVersions = {} } = query;
  const checkId = randomUUID();
  const requested = new Set(query.rules ?? Object.keys(catalog));
  const files = collectFiles(project, signal);
  const manifest = files.file(path.join(project, 'package.json'));
  const dsh = ports.host.declaresDsh(files.json(manifest)) || files.reference(path.join(project, '.dsh')).directory || Boolean(hostVersions.dsh);
  const hosts: Host[] = configurationHosts ?? [dsh ? 'dsh' : 'codex'];
  const findings: Finding[] = [];
  const scan: Scan = { roots: [], documents: new Set(), navigation: new Set(), limits: new Set() };
  const sourceRoots = [...new Set((query.sourceSkillRoots ?? []).map(value => path.resolve(project, value)))];
  const conventionalSourceRoot = path.join(project, 'skills');
  if (!sourceRoots.includes(conventionalSourceRoot) && files.reference(conventionalSourceRoot).state !== 'missing') {
    sourceRoots.unshift(conventionalSourceRoot);
  }
  for (const host of hosts) {
    const hostVersion = hostVersions[host];
    const scope = { project, cwd, host, hostVersion };
    const accepted = ports.host.supportsRules(scope);
    const selected = checkHost(files, scope, query, sourceRoots, scan, ports.host).filter(item => requested.has(item.rule)).map(item => {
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
      const finding = evaluate(scope, subject);
      if (subject.cause) finding.causedBy = causeIds.get(subject.cause) ?? subject.cause;
      if ((subject.rule === 'config.structure' || subject.rule === 'hook.definition') && !causeIds.has(subject.identity)) {
        causeIds.set(subject.identity, finding.id);
      }
      const edit = subject.edit;
      if (edit?.file.text !== undefined && finding.status === 'issue') {
        const before = edit.file.text;
        const after = before.slice(0, edit.start) + edit.replacement + before.slice(edit.end);
        const guards = [...new Map(edit.guards.filter(source => source.fingerprint && source.source !== edit.file.source)
          .map(source => [source.source, { path: source.source, sha256: source.fingerprint! }])).values()];
        try {
          finding.changeId = ports.createRepair({
            project, path: edit.file.source, before, after, guards, goal: finding.message.slice(0, 512),
            checkEvidence: { checkId, findingId: finding.id },
          });
        } catch (error) {
          if (!(error instanceof CoreError) || !['WORKSPACE_CONFLICT', 'CHANGE_CONFLICT', 'WORKSPACE_BUSY', 'RESOURCE_LIMIT'].includes(error.code)) throw error;
          finding.message += error.code === 'RESOURCE_LIMIT' ? ' The repair record exceeds its storage limit.' :
            ' The workspace changed before a repair could be saved.';
        }
      }
      findings.push(finding);
    }
  }
  const excluded = files.exclusions();
  for (const location of scan.navigation) {
    if (!scan.documents.has(location)) excluded.push({ path: location,
      reason: 'Link target exists. Its contents were outside the workflow dependency scan.' });
  }
  return { outputVersion: 2, kind: 'check', checkId, project, cwd, configurationHosts: hosts, hostVersions,
    capabilities: hosts.map(host => ({ host, discovery: true, loadObservation: false, isolatedExecution: false })),
    coverage: { skillRoots: scan.roots, readFiles: files.readFiles(), documents: [...scan.documents],
      excluded, limits: [...scan.limits] },
    truncated: scan.limits.size > 0, findings,
  };
}

export function checkWorkspace(request: Check | Recheck | Find, ports: CheckPorts, signal?: AbortSignal): CheckResult {
  if (request.action === 'check_findings') return checkFindings(request);
  if (request.action === 'check') {
    const query = normalize(request);
    assertDataOutside(query.project, 'checks-v1');
    const result = checked(query, ports, signal);
    return saveCheck({ ...query, configurationHosts: result.configurationHosts }, result, signal);
  }
  const past = readCheck(request.checkId);
  const originals = request.findingId ? past.result.findings.filter(item => item.id === request.findingId) : past.result.findings;
  if (request.findingId && !originals.length) throw new CoreError('FINDING_NOT_FOUND', 'Finding does not belong to the selected check.');
  let query: Check | undefined;
  try { query = normalize(past.query); }
  catch (error) { if (!(error instanceof CoreError && error.code === 'INVALID_ARGUMENT')) throw error; }
  if (!query || query.project !== past.query.project || query.cwd !== past.query.cwd) {
    return saveCheck(past.query, { ...past.result, checkId: randomUUID(), previousCheckId: request.checkId,
      truncated: true, coverage: undefined,
      changes: { new: 0, resolved: 0, removed: 0, open: 0, unmatched: originals.filter(actionable).length },
      findings: originals.map(prior => ({ ...prior, previousStatus: prior.status, changeId: undefined, status: 'unconfirmed',
        correspondence: 'scope_changed', message: 'The original workspace scope changed.' })),
    }, signal, Boolean(request.findingId));
  }
  const next = checked(query, ports, signal);
  const byId = new Map(next.findings.map(item => [item.id, item]));
  const family = (item: Finding) => JSON.stringify([item.host, item.rule, item.subject.slice(0, item.subject.lastIndexOf('/'))]);
  const filesFor = (item: Finding) => JSON.stringify([item.host, item.rule, item.subject.split('#')[0]]);
  const familyCounts = (items: Finding[]) => {
    const counts = new Map<string, number>();
    for (const item of items) {
      const key = family(item);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  };
  const before = familyCounts(past.result.findings);
  const after = familyCounts(next.findings);
  const freshSources = new Set(next.findings.filter(item => item.subject !== 'scope').map(filesFor));
  const result = originals.map((prior): Finding => {
    const match = byId.get(prior.id);
    byId.delete(prior.id);
    if (!isRule(prior.rule) || catalog[prior.rule].revision !== prior.revision) {
      return { ...prior, previousStatus: prior.status, changeId: undefined, status: 'unconfirmed', correspondence: 'revision_changed', message: 'The original rule revision changed.' };
    }
    if (match) {
      const key = family(prior);
      if (before.get(key) === after.get(key)) {
        return { ...match, previousStatus: prior.status, correspondence: 'matched' };
      }
      return { ...prior, previousStatus: prior.status, changeId: undefined, status: 'unconfirmed', correspondence: 'unmatched',
        message: 'The reference set changed. The original subject cannot be identified by its position alone.' };
    }
    return { ...prior, previousStatus: prior.status, changeId: undefined, status: 'unconfirmed',
      correspondence: freshSources.has(filesFor(prior)) || next.truncated ? 'unmatched' : 'removed',
      message: 'The original subject could not be matched to fresh evidence.',
    };
  });
  if (!request.findingId) for (const item of byId.values()) result.push({ ...item, correspondence: 'new' });
  const changes = { new: 0, resolved: 0, removed: 0, open: 0, unmatched: 0 };
  for (const finding of result) {
    const priorNeedsAttention = finding.previousStatus === 'issue' || finding.previousStatus === 'unconfirmed';
    if (finding.correspondence === 'new' && actionable(finding)) changes.new++;
    else if (finding.correspondence === 'matched') {
      if (actionable(finding)) changes.open++;
      else if (priorNeedsAttention && finding.status === 'pass') changes.resolved++;
    } else if (priorNeedsAttention) {
      if (finding.correspondence === 'removed') changes.removed++;
      else changes.unmatched++;
    }
  }
  return saveCheck(query, { ...next, previousCheckId: request.checkId, findings: result, changes }, signal, Boolean(request.findingId));
}
