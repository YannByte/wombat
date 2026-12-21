import path from 'node:path';
import type { Evidence } from '@wombat/protocol/contracts';
import {
  ancestors, evidence, nativeFact, object, scopedPath, skillTarget,
  type AgentConfiguration, type AgentTask, type Files, type Hook, type ImportFact,
  type ImportResolver, type InstructionDiscovery, type NativeFact, type Scope,
  type SkillDiscoveryResult, type SkillRoot, type Source, type StaticAgentAdapter,
  type TaskObservation,
} from '@wombat/workspace';
import { extractYamlFrontmatter, parseJsonStrict } from '@wombat/agent-support';

const CLAUDE_SKILL_DIRS = ['.claude/skills'] as const;
const CLAUDE_INSTRUCTION_FILES = ['CLAUDE.md', '.claude/CLAUDE.md', 'CLAUDE.local.md'] as const;
// Project settings are loaded before local settings; settings.local.json takes precedence over settings.json.
const CLAUDE_CONFIG_FILES = ['.claude/settings.json', '.claude/settings.local.json'] as const;
const CLAUDE_FIELDS: Readonly<Record<string, 'string' | 'number' | 'object' | 'array' | 'boolean'>> = {
  hooks: 'object',
  permissions: 'object',
  disableAllHooks: 'boolean',
  allowManagedPermissionRulesOnly: 'boolean',
  env: 'object',
  model: 'string',
  enabledPlugins: 'object',
  allowManagedHooksOnly: 'boolean',
};
const CLAUDE_HOOK_EVENTS = new Set(
  'PreToolUse PostToolUse PostToolUseFailure PermissionRequest UserPromptSubmit Notification Stop StopFailure SubagentStart SubagentStop SessionStart SessionEnd PreCompact PostCompact ConfigChange InstructionsLoaded TaskCompleted TeammateIdle WorktreeCreate WorktreeRemove Setup Elicitation ElicitationResult FileChanged CwdChanged'.split(' '),
);

function claudeHookTarget(command: string, scope: Scope, event: string): Hook['target'] {
  const match = /^(?<prefix>(?:bash |sh |node |python3 )?)"?\$(?:\{CLAUDE_PROJECT_DIR\}|CLAUDE_PROJECT_DIR)\//.exec(command);
  if (!match) return { command, knownCwd: event === 'SessionStart', cwd: scope.cwd };
  return {
    command: (match.groups?.prefix ?? '') + './' + command.slice(match[0].length).replace(/"(?=\s|$)/, ''),
    knownCwd: true,
    cwd: scope.project,
  };
}

export const nativeImports: ImportResolver = (files, project, roots) => {
  const facts: ImportFact[] = [];
  const sources = [...roots];
  const visited = new Set<string>();
  const scan = (file: Source, stack: string[]) => {
    if (visited.has(file.source) || file.text === undefined) return;
    visited.add(file.source);
    let code = false;
    let index = 0;
    let line = 0;
    for (const text of file.text.split('\n')) {
      line++;
      if (/^\s*(?:```|~~~)/.test(text)) {
        code = !code;
        continue;
      }
      if (code) continue;
      const candidate = text.replace(/`[^`]*`/g, '');
      for (const match of candidate.matchAll(/(?:^|\s)@([^\s,;)]+)/g)) {
        const name = match[1]!;
        if (!/[./$~]/.test(name)) continue;
        const target = /^[\w./-]+$/.test(name) ? scopedPath(project, path.dirname(file.source), name) : undefined;
        const next = target ? files.file(target) : undefined;
        const cycle = target && [...stack, file.source].includes(target);
        const atLimit = stack.length >= 4;
        const state = cycle ? 'invalid' : atLimit || !next ? 'unknown' : next.state;
        const item = nativeFact(
          file,
          state,
          cycle
            ? 'The native import chain contains a cycle.'
            : state === 'missing'
              ? 'The native import target is absent.'
              : state === 'present'
                ? 'The native import target is readable.'
                : 'The native import requires more scope, approval, or evidence.',
          String(++index),
          line,
        );
        if (next) item.evidence.push(evidence(next));
        facts.push({ ...item, from: file.source, target: next, locator: 'import/' + index });
        if (next && state === 'present' && /\.md$/i.test(next.source) && !visited.has(next.source)) {
          sources.push(next);
          scan(next, [...stack, file.source]);
        }
      }
    }
  };
  roots.forEach(root => scan(root, []));
  return { facts, sources };
};

function parseClaudeConfiguration(files: Files, scope: Scope): {
  records: AgentConfiguration[];
  facts: NativeFact[];
  hooks: Hook[];
} {
  const facts: NativeFact[] = [];
  const records: AgentConfiguration[] = [];
  const hooks: Hook[] = [];

  for (const name of CLAUDE_CONFIG_FILES) {
    const file = files.file(path.join(scope.project, name));
    if (file.state === 'missing') continue;
    let value: unknown;
    let duplicateHandlingUnconfirmed = false;
    if (file.text !== undefined) {
      const parsed = parseJsonStrict(file.text);
      if (parsed.ok) value = parsed.value;
      else if (parsed.reason === 'duplicate_keys') duplicateHandlingUnconfirmed = true;
    }
    if (!object(value) || duplicateHandlingUnconfirmed) {
      const status = file.state === 'present' && !duplicateHandlingUnconfirmed ? 'invalid' : 'unknown';
      facts.push(nativeFact(
        file,
        status,
        status === 'invalid'
          ? 'Agent configuration has invalid syntax.'
          : duplicateHandlingUnconfirmed
            ? 'The agent interpretation of repeated JSON keys is unconfirmed.'
            : 'Agent configuration could not be observed.',
      ));
      continue;
    }

    const invalid = Object.entries(CLAUDE_FIELDS).find(([key, type]) => {
      if (!Object.hasOwn(value, key)) return false;
      const part = value[key];
      return type === 'object'
        ? !object(part)
        : type === 'array'
          ? !Array.isArray(part) || part.some(item => typeof item !== 'string')
          : typeof part !== type;
    })?.[0];

    records.push({ value, source: file, ...(invalid ? { invalid } : {}) });
    const unsupported = Object.keys(value).some(key => !Object.hasOwn(CLAUDE_FIELDS, key) && key !== '$schema');
    const localNote = name.endsWith('settings.local.json') && records.length > 1
      ? ' Local settings take precedence over project settings.'
      : '';
    facts.push(nativeFact(
      file,
      invalid ? 'invalid' : unsupported ? 'unknown' : 'present',
      invalid
        ? `Configuration field "${invalid}" has the wrong type.`
        : unsupported
          ? 'Recognized fields are valid. Extension fields are unconfirmed.' + localNote
          : 'Recognized configuration fields are valid.' + localNote,
    ));

    if (invalid === 'hooks' || !object(value.hooks)) continue;
    let offset = 0;
    for (const [event, groups] of Object.entries(value.hooks)) {
      if (!Array.isArray(groups)) {
        hooks.push({ source: file, name: event, offset, target: claudeHookTarget('', scope, event), valid: false, supported: CLAUDE_HOOK_EVENTS.has(event) });
        continue;
      }
      for (const [g, group] of groups.slice(0, 32).entries()) {
        if (!object(group) || (group.matcher !== undefined && typeof group.matcher !== 'string') || !Array.isArray(group.hooks)) {
          hooks.push({ source: file, name: `${event}/${g + 1}`, offset, target: claudeHookTarget('', scope, event), valid: false, supported: CLAUDE_HOOK_EVENTS.has(event) });
          continue;
        }
        for (const [i, row] of group.hooks.slice(0, 32).entries()) {
          const command = object(row) && row.type === 'command' && typeof row.command === 'string' ? row.command : undefined;
          if (command && file.text) offset = Math.max(offset, file.text.indexOf(command, offset));
          const valid = object(row) && (
            row.type === 'command'
              ? Boolean(command?.trim())
              : row.type === 'http'
                ? typeof row.url === 'string'
                : ['prompt', 'agent'].includes(String(row.type)) && typeof row.prompt === 'string'
          );
          hooks.push({
            source: file,
            name: `${event}/${g + 1}/${i + 1}`,
            offset,
            command,
            target: claudeHookTarget(command ?? '', scope, event),
            valid,
            supported: CLAUDE_HOOK_EVENTS.has(event),
          });
          if (command) offset += command.length;
        }
      }
    }
  }
  return { records, facts, hooks };
}

function discoverClaudeInstructions(files: Files, scope: Scope): InstructionDiscovery {
  const instructions: Source[] = [];
  const observed: Source[] = [];
  for (const directory of ancestors(scope.project, scope.cwd)) {
    for (const name of CLAUDE_INSTRUCTION_FILES) {
      const file = files.file(path.join(directory, name));
      observed.push(file);
      if (file.text?.trim()) instructions.push(file);
    }
  }
  return {
    instructions,
    observed,
    equivalent: new Map(),
    truncated: new Set(),
    shadowedBy: new Map(),
    uncertain: false,
    dependencies: [],
  };
}

function discoverClaudeSkills(files: Files, scope: Scope, sourceRoots: string[]): SkillDiscoveryResult {
  const sources: Source[] = [];
  const facts: NativeFact[] = [];
  const roots: SkillRoot[] = [];
  const manifests = new Set<string>();
  const directories = new Map<string, SkillRoot['origin']>();
  for (const base of ancestors(scope.project, scope.cwd)) {
    directories.set(path.join(base, CLAUDE_SKILL_DIRS[0]), 'agent');
  }
  for (const directory of sourceRoots) {
    if (!directories.has(directory)) directories.set(directory, 'source');
  }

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
    const bundles = (inventory?.directories ?? []).map(name => ({ name, entry: path.join(name, 'SKILL.md') }));
    for (const { entry } of bundles) {
      const file = files.file(path.join(directory, entry));
      if (file.state === 'missing' || manifests.has(file.linkedTo??file.source)) continue;
      manifests.add(file.linkedTo??file.source);
      const fm = file.text !== undefined ? extractYamlFrontmatter(file.text) : undefined;
      const metadata = fm ? (!fm.present ? {} : fm.valid ? fm.data : undefined) : undefined;
      const skillName = metadata?.name;
      const description = metadata?.description;
      const valid = Boolean(
        metadata &&
        (description === undefined || (typeof description === 'string' && description.trim() && description.length <= 1024)) &&
        (skillName === undefined || (typeof skillName === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skillName) && skillName.length <= 64)),
      );
      facts.push(nativeFact(
        file,
        file.state !== 'present' ? 'unknown' : valid ? 'present' : 'invalid',
        file.state !== 'present'
          ? 'The Skill manifest is unreadable.'
          : valid
            ? 'The Skill frontmatter is valid.'
            : 'The Skill frontmatter or supported name and description is invalid.',
      ));
      if (file.text) sources.push(file);
    }
  }
  return { facts, sources, roots };
}

function observeClaudeTask(
  files: Files,
  scope: Scope,
  hooks: Hook[],
  config: AgentConfiguration[],
  task: AgentTask,
  selected?: string,
): TaskObservation[] {
  const source = selected ? files.file(selected) : undefined;
  const input = source ? files.json(source) : undefined;
  const agent = object(input) && object(input.agents) ? input.agents[scope.agent] : undefined;
  const observed = object(input) && input.project === scope.project && input.cwd === scope.cwd &&
    object(agent) && Boolean(scope.agentVersion) && agent.version === scope.agentVersion
    ? agent
    : undefined;
  const receipt = (detail: string) =>
    source && observed ? [{ ...evidence(source), basis: 'agent_observation' as const, detail }] : [];

  const result: TaskObservation[] = [];
  if (task.hook) {
    const target = hooks.find(hook => hook.name === task.hook || hook.name.split('/')[0] === task.hook);
    const status = object(observed?.hooks) ? observed.hooks[task.hook] : undefined;
    result.push({
      kind: 'hook',
      name: task.hook,
      declared: !!target,
      status: status === 'active' || status === 'unregistered' || status === 'disabled' || status === 'untrusted' ? status : undefined,
      evidence: [...(target ? [evidence(target.source)] : []), ...receipt('Selected version-bound hook observation.')],
    });
  }
  for (const operation of task.operations) {
    if (!operation) continue;
    const policy = object(observed?.permissions) ? observed.permissions[operation] : undefined;
    const value = object(policy) && typeof policy.source === 'string' ? policy.decision : undefined;
    const decision = value === 'allow' || value === 'deny' || value === 'ask' ? value : undefined;
    const configuredEvidence: Evidence[] = config
      .filter(item => Object.hasOwn(item.value, 'permissions') || Object.hasOwn(item.value, 'allowManagedPermissionRulesOnly'))
      .map(item => ({ ...evidence(item.source), detail: 'Static configuration only.' }));
    result.push({
      kind: 'policy',
      operation,
      decision,
      evidence: [
        ...configuredEvidence,
        ...receipt(decision && object(policy)
          ? 'Observed policy source: ' + String(policy.source).slice(0, 240)
          : 'Selected policy observation.'),
      ],
    });
  }
  return result;
}

export const claudeStaticAdapter: StaticAgentAdapter = {
  instructionTarget: 'CLAUDE.md',
  skillDirectories: CLAUDE_SKILL_DIRS,
  surface: 'claude-code.workspace@2',
  supportsOverlay: false,
  matchesLayout(target) {
    return target === 'CLAUDE.md' || (skillTarget.test(target) && CLAUDE_SKILL_DIRS.some(root => target.startsWith(root + '/')));
  },
  skillConflict(_target, others) {
    return others.size > 0;
  },
  imports: nativeImports,
  configuration: parseClaudeConfiguration,
  instructions: discoverClaudeInstructions,
  skills: discoverClaudeSkills,
  observe: observeClaudeTask,
};
