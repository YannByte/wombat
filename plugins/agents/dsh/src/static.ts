import path from 'node:path';
import type { Evidence } from '@wombat/workspace/contracts';
import {
  ancestors, evidence, lineAt, nativeFact, object, scopedPath, skillTarget,
  type AgentConfiguration, type AgentTask, type FactState, type Files, type Hook,
  type InstructionDiscovery, type NativeFact, type Scope, type SkillDiscoveryResult,
  type SkillRoot, type Source, type StaticAgentAdapter, type TaskObservation,
} from '@wombat/workspace';
import { extractYamlFrontmatter, parseJsonStrict, parseYamlSafe, utf8ByteLength } from '@wombat/agent-support';

export const DSH_DEFAULT_INSTRUCTION_MAX_BYTES = 65536;
const DSH_SKILL_DIRS = ['.dsh/skills', '.agents/skills'] as const;
const DSH_CANDIDATE_GROUPS = [
  ['AGENTS.md', 'CLAUDE.md'],
  ['AGENTS.local.md', 'CLAUDE.local.md'],
] as const;
const DSH_LEGACY_SKILL_KEYS = new Set(['userInvocable','disableModelInvocation','modelInvocable']);

function invocationFlag(value: unknown, fallback: boolean): boolean | undefined {
  if (value === undefined) return fallback;
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1') return true;
  if (value === 0 || value === '0') return false;
  if (typeof value === 'string') {
    switch (value.toLowerCase()) {
      case 'true': case 'yes': case 'on': return true;
      case 'false': case 'no': case 'off': return false;
    }
  }
  return undefined;
}

export function declaresDsh(manifest: unknown): boolean {
  return object(manifest) && (
    Object.hasOwn(manifest, 'dsh') ||
    (object(manifest.engines) && Object.hasOwn(manifest.engines, 'dsh'))
  );
}

/**
 * Resolve DSH's project root by walking upward from cwd to the authorized project root
 * looking for the nearest .git marker (directory or file). If none exists within the
 * authorized scope, fall back to cwd and flag an outer-boundary uncertainty if the
 * authorized scope does not reach the filesystem root.
 */
export function resolveDshProjectRoot(files: Files, scope: Scope): {
  root: string;
  markerFound: boolean;
  uncertain: boolean;
  gap?: string;
} {
  const chain = ancestors(scope.project, scope.cwd);
  // Walk from cwd upward to scope.project to pick the nearest .git root.
  for (let i = chain.length - 1; i >= 0; i--) {
    const dir = chain[i]!;
    const marker = files.reference(path.join(dir, '.git'));
    if (marker.state === 'present') {
      return { root: dir, markerFound: true, uncertain: false };
    }
    if (marker.state === 'unknown') {
      return {
        root: scope.cwd,
        markerFound: false,
        uncertain: true,
        gap: `DSH project root could not be confirmed because ${marker.source} is unreadable.`,
      };
    }
  }
  const atFilesystemRoot = path.dirname(scope.project) === scope.project;
  if (atFilesystemRoot) {
    return { root: scope.cwd, markerFound: false, uncertain: false };
  }
  return {
    root: scope.cwd,
    markerFound: false,
    uncertain: true,
    gap: 'No .git root was found within the authorized workspace scope; outer directories above the authorized root were not searched.',
  };
}

function patchStructure(file: Source): { state: FactState; message: string } {
  if (file.state === 'missing') return { state: 'missing', message: 'The declared DSH bundle patch is absent.' };
  if (file.text === undefined) return { state: 'unknown', message: 'The declared DSH bundle patch could not be read.' };
  const parsed = parseYamlSafe(file.text, { allowJsTag: true });
  if (!parsed.ok) return { state: 'invalid', message: 'The DSH bundle patch has invalid YAML.' };
  const patch = parsed.value;
  if (!Array.isArray(patch) || patch.some(entry => !object(entry) ||
      (Object.hasOwn(entry, 'insert') && (!Array.isArray(entry.insert) || entry.insert.some(row => !object(row)))))) {
    return { state: 'invalid', message: 'A DSH bundle patch must contain a YAML list of patch mappings with mapping-only insert lists.' };
  }
  if (parsed.hasDynamicTag) {
    return {
      state: 'unknown',
      message: 'The DSH bundle patch structure is valid. Embedded dynamic expressions were read as data, so effective configuration is unconfirmed.',
    };
  }
  return { state: 'present', message: 'The DSH bundle patch structure is valid.' };
}

export function dshBundle(files: Files, scope: Scope, manifest: Source): NativeFact[] {
  const data = files.json(manifest);
  if (manifest.text !== undefined && !object(data)) {
    return [nativeFact(manifest, 'invalid', 'The package manifest must contain a JSON object.')];
  }
  const declaration = object(data) ? data.dsh : undefined;
  if (declaration === undefined) return [];
  const line = (key: string) => {
    const offset = manifest.text?.search(new RegExp('"' + key + '"\\s*:')) ?? -1;
    return offset < 0 ? undefined : lineAt(manifest.text ?? '', offset);
  };
  if (!object(declaration)) {
    return [nativeFact(manifest, 'invalid', 'The DSH declaration must be an object.', 'dsh', line('dsh'))];
  }
  if (!Object.hasOwn(declaration, 'bundle')) return [];
  const patch = object(declaration.bundle) ? declaration.bundle.patch : undefined;
  const entries: unknown[] = Array.isArray(patch) ? patch : [patch];
  const location = line('patch') ?? line('bundle');
  if (!entries.every((item): item is string => typeof item === 'string' && Boolean(item.trim()))) {
    return [nativeFact(manifest, 'invalid', 'dsh.bundle.patch must declare a path or a list of paths.', 'dsh.bundle.patch', location)];
  }
  return entries.map((entry, index) => {
    const locator = Array.isArray(patch) ? `dsh.bundle.patch/${index + 1}` : 'dsh.bundle.patch';
    const target = !entry.includes('\\') && !/^[\w+.-]+:/.test(entry)
      ? scopedPath(scope.project, path.dirname(manifest.source), entry)
      : undefined;
    if (!target) {
      return nativeFact(manifest, 'unknown', 'The declared DSH bundle patch path is outside the readable workspace scope.', locator, location);
    }
    const file = files.reference(target);
    const { state, message } = file.directory
      ? { state: 'invalid' as const, message: 'The declared DSH bundle patch points to a directory.' }
      : patchStructure(file);
    const subject = nativeFact(manifest, state, message, locator, location);
    subject.evidence.push(evidence(file));
    return subject;
  });
}

function parseDshConfiguration(files: Files, scope: Scope): {
  records: AgentConfiguration[];
  facts: NativeFact[];
  hooks: Hook[];
} {
  const { root } = resolveDshProjectRoot(files, scope);
  const records: AgentConfiguration[] = [];
  const facts: NativeFact[] = [];
  const hooks: Hook[] = [];

  for (const name of ['.dsh/cordis.patch.yml', '.dsh/cordis.patch.yaml']) {
    const file = files.file(path.join(root, name));
    if (file.state === 'missing') continue;
    const { state, message } = patchStructure(file);
    facts.push(nativeFact(file, state, message + ' Profile declarations alone do not confirm runtime state.'));
    if (state === 'present' || state === 'unknown') {
      records.push({ source: file, value: { patch: name } });
    }
  }

  for (const name of ['.dsh/config.json', '.dsh/settings.json']) {
    const file = files.file(path.join(root, name));
    if (file.state === 'missing') continue;
    const parsed = file.text !== undefined ? parseJsonStrict(file.text) : undefined;
    if (!parsed || !parsed.ok || !object(parsed.value)) {
      const duplicate = parsed && !parsed.ok && parsed.reason === 'duplicate_keys';
      const status = file.state === 'present' && !duplicate ? 'invalid' : 'unknown';
      facts.push(nativeFact(
        file,
        status,
        status === 'invalid'
          ? 'DSH configuration has invalid JSON syntax.'
          : duplicate
            ? 'The DSH interpretation of repeated JSON keys is unconfirmed.'
            : 'DSH configuration could not be observed.',
      ));
      continue;
    }
    records.push({ source: file, value: parsed.value });
    facts.push(nativeFact(
      file,
      'unknown',
      'DSH static profile declaration is structurally valid. Effective runtime profile state requires execution evidence.',
    ));
  }

  return { records, facts, hooks };
}

// The native instruction frame includes a 235-byte introduction, opening
// and closing tags, separators, headings and (when necessary) an omission notice.
// Keep the source bytes intact. Only duplicate detection trims whitespace.
function instructionBytes(root: string, chain: Source[], start: number) {
  const name = (file: Source) => path.relative(root,file.source).split(path.sep).join('/');
  const marker = start ? 'Workspace instruction budget ' + DSH_DEFAULT_INSTRUCTION_MAX_BYTES +
    ' bytes: omitted ' + chain.slice(0,start).map(name).join(', ') + '\n\n' : '';
  const blocks = chain.slice(start).map(file => 'Instructions from: ' + name(file) + '\n\n' + file.text);
  const body = (marker + blocks.join('\n\n')).replaceAll('</system-reminder>', '<\\/system-reminder>');
  return 235 + utf8ByteLength('<system-reminder>\n\n\n' + body + '\n</system-reminder>');
}

function discoverDshInstructions(files: Files, scope: Scope): InstructionDiscovery {
  const resolved = resolveDshProjectRoot(files, scope);
  const { root } = resolved;
  const observed: Source[] = [];
  const candidates: Source[] = [];
  const equivalent = new Map<string, string>();
  const shadowedBy = new Map<string, string>();
  const truncated = new Set<string>();
  const omitted = new Set<string>();
  const reasons = new Map<string, string>();
  const gaps: string[] = resolved.gap ? [resolved.gap] : [];

  for (const directory of ancestors(root, scope.cwd)) {
    for (const group of DSH_CANDIDATE_GROUPS) {
      const seenTrimmed = new Map<string, Source>();
      for (const name of group) {
        const file = files.file(path.join(directory, name));
        observed.push(file);
        if (file.state === 'unknown') continue;
        const trimmed = file.text?.trim();
        if (!trimmed) continue;
        const prior = seenTrimmed.get(trimmed);
        if (prior) {
          equivalent.set(file.source, prior.source);
          reasons.set(file.source, `Deduplicated within candidate group; equivalent trimmed content to ${path.basename(prior.source)}.`);
          continue;
        }
        seenTrimmed.set(trimmed, file);
        candidates.push(file);
      }
    }
  }

  // Preserve the most specific suffix first. Only the last entry can
  // be truncated, after all less specific sections have been omitted.
  let start = 0;
  while (start < candidates.length && instructionBytes(root,candidates,start) > DSH_DEFAULT_INSTRUCTION_MAX_BYTES) {
    const file = candidates[start++]!;
    const last = start === candidates.length;
    (last ? truncated : omitted).add(file.source);
    reasons.set(file.source, 'The ' + DSH_DEFAULT_INSTRUCTION_MAX_BYTES + '-byte DSH instruction budget ' +
      (last ? 'truncates this entry.' : 'omits this entry to preserve more specific instructions.'));
  }
  const instructions = candidates.slice(start);
  for (const [file,owner] of equivalent) {
    if (!truncated.has(owner) && !omitted.has(owner)) continue;
    equivalent.delete(file);
    (truncated.has(owner) ? truncated : omitted).add(file);
    reasons.set(file,'The equivalent entry is not fully included in the DSH instruction budget.');
  }
  return {
    instructions,
    observed,
    equivalent,
    dependencies: [],
    truncated,
    omitted,
    shadowedBy,
    reasons,
    gaps,
    uncertain: resolved.uncertain,
  };
}

interface ValidatedSkill {
  file: Source;
  origin: SkillRoot['origin'];
  rootDir: string;
  skillName: string;
  userInvocable: boolean;
  modelInvocable: boolean;
  fact: NativeFact;
}

function discoverDshSkills(files: Files, scope: Scope, sourceRoots: string[]): SkillDiscoveryResult {
  const resolved = resolveDshProjectRoot(files, scope);
  const { root } = resolved;
  const preferredRoot = path.join(root, DSH_SKILL_DIRS[0]);
  const directories = new Map<string, SkillRoot['origin']>();
  for (const folder of DSH_SKILL_DIRS) {
    directories.set(path.join(root, folder), 'agent');
  }
  for (const directory of sourceRoots) {
    if (!directories.has(directory)) directories.set(directory, 'source');
  }

  const roots: SkillRoot[] = [];
  const facts: NativeFact[] = [];
  const sources: Source[] = [];
  const overrides: [string, string][] = [];
  const invocation = new Map<string, { userInvocable: boolean; modelInvocable: boolean }>();
  const ignored = new Map<string, string>();
  const gaps: string[] = resolved.gap ? [resolved.gap] : [];
  const seenFiles = new Set<string>();
  const validCandidates: ValidatedSkill[] = [];

  // Pass 1: Discover and validate manifests before resolving duplicate-name precedence.
  for (const [directory, origin] of directories) {
    const inventory = files.list(directory);
    roots.push({
      agent: scope.agent,
      path: directory,
      origin,
      status: !inventory ? 'unconfirmed' : inventory.absent ? 'absent' : inventory.complete ? 'scanned' : 'partial',
    });
    if (!inventory || !inventory.complete || (origin === 'source' && inventory.absent)) {
      facts.push(nativeFact(
        { source: directory, state: 'unknown', detail: 'Discovery scope is unreadable.' },
        'unknown',
        'The Skill root could not be fully scanned.',
      ));
    }

    const entries: { entry: string; flat: boolean }[] = [
      ...(inventory?.directories ?? []).slice().sort().map(name => ({ entry: path.join(name, 'SKILL.md'), flat: false })),
      ...(origin === 'agent'
        ? (inventory?.files ?? []).filter(name => name.endsWith('.md')).sort().map(name => ({ entry: name, flat: true }))
        : []),
    ];

    for (const { entry, flat } of entries) {
      const file = files.file(path.join(directory, entry));
      if (file.state === 'missing' || seenFiles.has(file.source)) continue;
      seenFiles.add(file.source);

      if (file.state !== 'present' || file.text === undefined) {
        facts.push(nativeFact(file, 'unknown', 'The Skill manifest is unreadable.'));
        continue;
      }

      const fm = extractYamlFrontmatter(file.text);
      // Top-level Markdown files without frontmatter may be directory guidance; DSH ignores them.
      if (flat && !fm.present) {
        ignored.set(file.source, 'Top-level Markdown file has no YAML frontmatter and is ignored by DSH as non-Skill guidance.');
        facts.push(nativeFact(
          file,
          'irrelevant',
          'Ignored by DSH because this top-level Markdown file has no Skill frontmatter (may be directory guidance; do not rewrite guidance as a Skill).',
        ));
        continue;
      }

      if (!fm.present || !fm.valid) {
        facts.push(nativeFact(file, 'invalid', 'The DSH Skill frontmatter is missing or invalid YAML.'));
        sources.push(file);
        continue;
      }

      const metadata = fm.data;
      const legacyKey = Object.keys(metadata).find(key => DSH_LEGACY_SKILL_KEYS.has(key));
      if (legacyKey) {
        facts.push(nativeFact(file, 'invalid', `The DSH Skill manifest uses unsupported legacy field "${legacyKey}".`));
        sources.push(file);
        continue;
      }

      const rawUserInvocable = invocationFlag(metadata['user-invocable'],true);
      if (rawUserInvocable === undefined) {
        facts.push(nativeFact(file, 'invalid', 'The DSH Skill field "user-invocable" must be a boolean.'));
        sources.push(file);
        continue;
      }
      const rawDisableModel = invocationFlag(metadata['disable-model-invocation'],false);
      if (rawDisableModel === undefined) {
        facts.push(nativeFact(file, 'invalid', 'The DSH Skill field "disable-model-invocation" must be a boolean.'));
        sources.push(file);
        continue;
      }

      const skillName = metadata.name;
      const description = metadata.description;
      const validIdentity = typeof skillName === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skillName) &&
        typeof description === 'string' && description.length > 0;
      if (!validIdentity) {
        facts.push(nativeFact(file, 'invalid', 'The DSH Skill frontmatter requires a kebab-case name and nonempty description.'));
        sources.push(file);
        continue;
      }

      const userInvocable = rawUserInvocable;
      const modelInvocable = !rawDisableModel;
      invocation.set(file.source, { userInvocable, modelInvocable });
      const subject = nativeFact(file, 'present', 'The Skill frontmatter is valid.');
      facts.push(subject);
      sources.push(file);
      validCandidates.push({
        file,
        origin,
        rootDir: directory,
        skillName,
        userInvocable,
        modelInvocable,
        fact: subject,
      });
    }
  }

  // Pass 2: Resolve duplicate names strictly among valid native candidates.
  // Invalid candidates are never registered as winners and cannot shadow valid ones.
  const winners = new Map<string, ValidatedSkill>();
  for (const candidate of validCandidates) {
    if (candidate.origin !== 'agent') continue;
    const prior = winners.get(candidate.skillName);
    if (!prior) {
      winners.set(candidate.skillName, candidate);
      continue;
    }
    overrides.push([prior.file.source, candidate.file.source]);
    const reason = prior.rootDir === preferredRoot && candidate.rootDir !== preferredRoot
      ? ' The DSH-specific project root takes precedence over this shared Skill.'
      : ' Another valid DSH Skill with the same name takes precedence.';
    candidate.fact.detail += reason;
    candidate.fact.evidence.push(evidence(prior.file));
  }

  return { facts, sources, roots, overrides, invocation, ignored, gaps };
}

function observeDshTask(
  _files: Files,
  _scope: Scope,
  hooks: Hook[],
  config: AgentConfiguration[],
  task: AgentTask,
): TaskObservation[] {
  const result: TaskObservation[] = [];
  if (task.hook) {
    const target = hooks.find(hook => hook.name === task.hook || hook.name.split('/')[0] === task.hook);
    result.push({
      kind: 'hook',
      name: task.hook,
      declared: !!target,
      status: undefined,
      evidence: target ? [evidence(target.source)] : [],
    });
  }
  for (const operation of task.operations) {
    if (!operation) continue;
    const configuredEvidence: Evidence[] = config.map(item => ({
      ...evidence(item.source),
      detail: 'Static DSH profile declaration only; runtime permissions are unconfirmed.',
    }));
    result.push({
      kind: 'policy',
      operation,
      decision: undefined,
      evidence: configuredEvidence,
    });
  }
  return result;
}

export const dshStaticAdapter: StaticAgentAdapter = {
  instructionTarget: 'AGENTS.md',
  skillDirectories: DSH_SKILL_DIRS,
  surface: 'dsh.workspace@3',
  supportsOverlay: false,
  matches(files, project, version) {
    return declaresDsh(files.json(files.file(path.join(project, 'package.json')))) ||
      files.reference(path.join(project, '.dsh')).directory ||
      Boolean(version);
  },
  matchesLayout(target) {
    return target === 'AGENTS.md' || (skillTarget.test(target) && DSH_SKILL_DIRS.some(root => target.startsWith(root + '/')));
  },
  skillConflict(target, others) {
    return target.startsWith('.agents/') && [...others].some(file => file.startsWith('.dsh/skills/'));
  },
  bundle: dshBundle,
  configuration: parseDshConfiguration,
  instructions: discoverDshInstructions,
  skills: discoverDshSkills,
  observe: observeDshTask,
};
