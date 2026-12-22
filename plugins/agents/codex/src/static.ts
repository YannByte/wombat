import path from 'node:path';
import type { Evidence } from '@wombat/workspace/contracts';
import {
  ancestors, evidence, nativeFact, object, skillTarget,
  type AgentConfiguration, type AgentTask, type Files, type Hook, type InstructionDiscovery,
  type NativeFact, type Scope, type SkillDiscoveryResult, type SkillRoot, type Source,
  type StaticAgentAdapter, type TaskObservation,
} from '@wombat/workspace';
import { extractYamlFrontmatter, parseJsonStrict, parseTomlSafe, utf8ByteLength } from '@wombat/agent-support';

const CODEX_SKILL_DIRS = ['.agents/skills'] as const;
const CODEX_INSTRUCTION_FILES = ['AGENTS.override.md', 'AGENTS.md'] as const;
const CODEX_DEFAULT_MAX_BYTES = 32768;
const CODEX_CONFIG_FILES = ['.codex/config.toml', '.codex/hooks.json'] as const;
const CODEX_FIELDS: Readonly<Record<string, 'string' | 'number' | 'object' | 'array' | 'boolean'>> = {
  description: 'string',
  approval_policy: 'string',
  sandbox_mode: 'string',
  project_doc_max_bytes: 'number',
  project_doc_fallback_filenames: 'array',
  hooks: 'object',
  features: 'object',
  mcp_servers: 'object',
  model: 'string',
};
export const CODEX_HOOK_EVENTS = new Set(
  'SessionStart SessionEnd UserPromptSubmit PreToolUse PostToolUse PermissionRequest PreCompact PostCompact SubagentStart SubagentStop Stop Interrupt'.split(' '),
);

// Only report a required expansion, never arbitrary CLAUDE_* names. Plugin
// hooks may have compatibility variables. No environment or shell is queried.
function projectVariable(command:string) {
  let quote='';
  for (let i=0;i<command.length;i++) {
    const ch=command[i];
    if (ch==='\\' && quote!=="'") { i++; continue; }
    if (quote && ch===quote) { quote=''; continue; }
    if (quote==="'") continue;
    if (!quote && (ch==="'" || ch==='"')) { quote=ch; continue; }
    if (!quote && ch==='#' && (!i || /\s/.test(command[i-1]))) {
      i=command.indexOf('\n',i);
      if (i<0) break;
      continue;
    }
    if (!quote && command.startsWith('CLAUDE_PROJECT_DIR=',i) && (!i || /[\s;&|]/.test(command[i-1]))) return;
    if (ch==='$' && /^\$(?:(?:env:)?CLAUDE_PROJECT_DIR\b|\{CLAUDE_PROJECT_DIR(?:\}|:?\?))/.test(command.slice(i)))
      return {name:'CLAUDE_PROJECT_DIR',provider:'Claude Code',host:'Codex'};
  }
}

function parseCodexConfiguration(files: Files, scope: Scope): {
  records: AgentConfiguration[];
  facts: NativeFact[];
  hooks: Hook[];
} {
  const facts: NativeFact[] = [];
  const records: AgentConfiguration[] = [];
  const hooks: Hook[] = [];

  for (const name of CODEX_CONFIG_FILES) {
    const file = files.file(path.join(scope.project, name));
    if (file.state === 'missing') continue;
    let value: unknown;
    let duplicateHandlingUnconfirmed = false;
    if (file.text !== undefined) {
      if (name.endsWith('.toml')) {
        const parsed = parseTomlSafe(file.text);
        if (parsed.ok) value = parsed.value;
      } else {
        const parsed = parseJsonStrict(file.text);
        if (parsed.ok) value = parsed.value;
        else if (parsed.reason === 'duplicate_keys') duplicateHandlingUnconfirmed = true;
      }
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

    const invalid = Object.entries(CODEX_FIELDS).find(([key, type]) => {
      if (!Object.hasOwn(value, key)) return false;
      const part = value[key];
      return type === 'object'
        ? !object(part)
        : type === 'array'
          ? !Array.isArray(part) || part.some(item => typeof item !== 'string')
          : typeof part !== type ||
            (key === 'project_doc_max_bytes' && (!Number.isSafeInteger(part) || (part as number) < 0));
    })?.[0];

    records.push({ value, source: file, ...(invalid ? { invalid } : {}) });
    const unsupported = Object.keys(value).some(key => !Object.hasOwn(CODEX_FIELDS, key) && key !== '$schema');
    facts.push(nativeFact(
      file,
      invalid ? 'invalid' : unsupported ? 'unknown' : 'present',
      invalid
        ? `Configuration field "${invalid}" has the wrong type.`
        : unsupported
          ? 'Recognized fields are valid. Extension fields are unconfirmed.'
          : 'Recognized configuration fields are valid.',
    ));

    if (invalid === 'hooks' || !object(value.hooks)) continue;
    let offset = 0;
    for (const [event, groups] of Object.entries(value.hooks)) {
      const target = (command: string) => ({ command, knownCwd: true, cwd: scope.cwd });
      if (!Array.isArray(groups)) {
        hooks.push({ source: file, name: event, offset, target: target(''), valid: false, supported: CODEX_HOOK_EVENTS.has(event) });
        continue;
      }
      for (const [g, group] of groups.slice(0, 32).entries()) {
        if (!object(group) || (group.matcher !== undefined && typeof group.matcher !== 'string') || !Array.isArray(group.hooks)) {
          hooks.push({ source: file, name: `${event}/${g + 1}`, offset, target: target(''), valid: false, supported: CODEX_HOOK_EVENTS.has(event) });
          continue;
        }
        for (const [i, row] of group.hooks.slice(0, 32).entries()) {
          const command = object(row) && row.type === 'command' && typeof row.command === 'string' ? row.command : undefined;
          if (command && file.text) {
            const quoted=file.text.indexOf(JSON.stringify(command),offset);
            offset=Math.max(offset,quoted>=0?quoted+1:file.text.indexOf(command,offset));
          }
          const valid = object(row) && (
            row.type === 'command'
              ? Boolean(command?.trim())
              : row.type === 'mcp_tool'
                ? typeof row.server === 'string' && typeof row.tool === 'string'
                : ['prompt', 'agent'].includes(String(row.type)) && typeof row.prompt === 'string'
          );
          hooks.push({
            source: file,
            name: `${event}/${g + 1}/${i + 1}`,
            offset,
            command,
            foreignProjectVariable: command ? projectVariable(command) : undefined,
            target: target(command ?? ''),
            valid,
            supported: CODEX_HOOK_EVENTS.has(event),
          });
          if (command) offset += command.length;
        }
      }
    }
  }
  return { records, facts, hooks };
}

function discoverCodexInstructions(
  files: Files,
  scope: Scope,
  config: ReturnType<typeof parseCodexConfiguration>,
): InstructionDiscovery {
  const instructions: Source[] = [];
  const effective = new Set<string>();
  const equivalent = new Map<string, string>();
  const truncated = new Set<string>();
  const shadowedBy = new Map<string, string>();
  const reasons = new Map<string, string>();
  const settings = config.records.find(record => record.source.source.endsWith('config.toml'));
  const budget = settings?.value.project_doc_max_bytes;
  const fallback = settings?.value.project_doc_fallback_filenames;
  const names: string[] = [...CODEX_INSTRUCTION_FILES];
  if (Array.isArray(fallback)) {
    names.push(...fallback.filter((name): name is string => typeof name === 'string' && /^[\w.-]+\.md$/i.test(name)));
  }

  const observed: Source[] = [];
  const limit = typeof budget === 'number' ? budget : CODEX_DEFAULT_MAX_BYTES;
  let remaining = limit;
  const omitted = new Set<string>();
  for (const directory of ancestors(scope.project, scope.cwd)) {
    const candidates = names.map(name => files.file(path.join(directory, name)));
    observed.push(...candidates);
    // An unreadable higher-priority entry may shadow lower-priority files in the same directory.
    const unknown = candidates.findIndex(file => file.state === 'unknown');
    const selected = (unknown < 0 ? candidates : candidates.slice(0, unknown)).filter(file => file.text?.trim());
    const winner = selected[0];
    if (winner) {
      const size = utf8ByteLength(winner.text ?? '');
      if (size > remaining) {
        (remaining ? truncated : omitted).add(winner.source);
        reasons.set(winner.source, 'The combined Codex instruction chain exceeds project_doc_max_bytes (' +
          limit + ' bytes). This entry is ' + (remaining ? 'truncated.' : 'omitted.'));
        remaining = 0;
      } else {
        remaining -= size;
        effective.add(winner.source);
        instructions.push(winner);
      }
      for (const item of selected.slice(1)) {
        shadowedBy.set(item.source, winner.source);
        if (item.text === winner.text && effective.has(winner.source)) {
          equivalent.set(item.source, winner.source);
        }
      }
    }
  }

  // A broken Hook file does not affect instruction precedence.
  const uncertain = settings
    ? !!settings.invalid
    : config.facts.some(item => item.evidence[0]?.source.endsWith('config.toml'));
  const dependencies = settings && (Array.isArray(fallback) || typeof budget === 'number') ? [settings.source] : [];
  return { instructions, observed, equivalent, truncated, omitted, shadowedBy, reasons, uncertain, dependencies };
}

function discoverCodexSkills(files: Files, scope: Scope, sourceRoots: string[]): SkillDiscoveryResult {
  const sources: Source[] = [];
  const facts: NativeFact[] = [];
  const roots: SkillRoot[] = [];
  const manifests = new Set<string>();
  const directories = new Map<string, SkillRoot['origin']>();
  for (const base of ancestors(scope.project, scope.cwd)) {
    directories.set(path.join(base, CODEX_SKILL_DIRS[0]), 'agent');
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
    for (const { name, entry } of bundles) {
      const file = files.file(path.join(directory, entry));
      if (file.state === 'missing' || manifests.has(file.linkedTo??file.source)) continue;
      manifests.add(file.linkedTo??file.source);
      const fm = file.text !== undefined ? extractYamlFrontmatter(file.text) : undefined;
      const metadata = fm && fm.present && fm.valid ? fm.data : undefined;
      const skillName = metadata?.name;
      const description = metadata?.description;
      const valid = Boolean(
        metadata &&
        typeof description === 'string' &&
        description.trim() &&
        description.length <= 1024 &&
        typeof skillName === 'string' &&
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skillName) &&
        skillName.length <= 64 &&
        skillName === name,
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

function observeCodexTask(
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
      .filter(item => Object.hasOwn(item.value, 'permissions') || Object.hasOwn(item.value, 'sandbox_mode'))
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

export const codexStaticAdapter: StaticAgentAdapter = {
  instructionTarget: 'AGENTS.md',
  skillDirectories: CODEX_SKILL_DIRS,
  surface: 'codex.workspace@3',
  supportsOverlay: true,
  matchesLayout(target) {
    return target === 'AGENTS.md' || (skillTarget.test(target) && CODEX_SKILL_DIRS.some(root => target.startsWith(root + '/')));
  },
  skillConflict(_target, others) {
    return others.size > 0;
  },
  personalTarget(filePath) {
    if (/^\.codex\/(?:AGENTS(?:\.override)?\.md|skills\/[a-z0-9-]{1,64}\/SKILL\.md)$/.test(filePath)) {
      return filePath.slice('.codex/'.length);
    }
    return undefined;
  },
  configuration: parseCodexConfiguration,
  instructions: discoverCodexInstructions,
  skills: discoverCodexSkills,
  observe: observeCodexTask,
};
