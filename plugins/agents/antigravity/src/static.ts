import path from 'node:path';
import type { Evidence } from '@wombat/protocol/contracts';
import {
  ancestors, evidence, nativeFact, object, scopedPath, skillTarget,
  type AgentConfiguration, type AgentTask, type Files, type Hook, type ImportFact,
  type ImportResolver, type InstructionDiscovery, type NativeFact, type Scope,
  type SkillDiscoveryResult, type SkillRoot, type Source, type StaticAgentAdapter,
  type TaskObservation,
} from '@wombat/workspace';
import { extractYamlFrontmatter, parseJsonStrict, utf8ByteLength } from '@wombat/agent-support';

export const ANTIGRAVITY_DEFAULT_INSTRUCTION_MAX_BYTES = 24000;
export const ANTIGRAVITY_DEFAULT_RULES_TOKEN_BUDGET = 20000;
export const ANTIGRAVITY_CUSTOMIZATION_ROOTS = ['.agents', '.agent', '_agents', '_agent'] as const;
export const ANTIGRAVITY_SKILL_DIRS = ['.agents/skills', '.agent/skills', '_agents/skills', '_agent/skills'] as const;
const ANTIGRAVITY_INSTRUCTION_FILES = ['GEMINI.md', 'AGENTS.md'] as const;
const ANTIGRAVITY_HOOK_EVENTS = new Set([
  'SessionStart', 'PreToolUse', 'PostToolUse', 'PreInvocation', 'PostInvocation', 'Stop',
]);
const ANTIGRAVITY_TOOL_HOOK_EVENTS = new Set(['PreToolUse', 'PostToolUse']);
const ANTIGRAVITY_PLUGIN_MANIFESTS = [
  'plugin.json',
  '.antigravity-plugin/plugin.json',
  '.gemini-plugin/plugin.json',
] as const;

interface JsonConfigEntry {
  path: string;
  include_only?: string[];
  exclude?: string[];
}

interface ParsedJsonConfig {
  entries: JsonConfigEntry[];
  inherits: JsonConfigEntry[];
}

interface DiscoveredPlugin {
  name: string;
  dir: string;
  manifest: Source;
  disabled: boolean;
}

export function resolveAntigravityProjectRoot(files: Files, scope: Scope): {
  root: string;
  markerFound: boolean;
  uncertain: boolean;
  gap?: string;
} {
  const chain = ancestors(scope.project, scope.cwd);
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
        gap: `Antigravity project root could not be confirmed because ${marker.source} is unreadable.`,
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

function stringList(value: unknown): string[] | undefined {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) return undefined;
  return value;
}

function parseJsonConfigEntries(value: unknown): ParsedJsonConfig | undefined {
  if (!object(value)) return undefined;
  const parseList = (raw: unknown): JsonConfigEntry[] | undefined => {
    if (raw === undefined) return [];
    if (!Array.isArray(raw)) return undefined;
    const items: JsonConfigEntry[] = [];
    for (const item of raw) {
      if (!object(item) || typeof item.path !== 'string' || !item.path.trim()) return undefined;
      const includeOnly = stringList(item.include_only);
      const exclude = stringList(item.exclude);
      if (!includeOnly || !exclude) return undefined;
      items.push({
        path: item.path.trim(),
        ...(item.include_only !== undefined ? { include_only: includeOnly } : {}),
        ...(item.exclude !== undefined ? { exclude } : {}),
      });
    }
    return items;
  };
  const entries = parseList(value.entries);
  const inherits = parseList(value.inherits);
  if (!entries || !inherits) return undefined;
  return { entries, inherits };
}

function resolveDeclaredPath(project: string, baseDir: string, raw: string): {
  resolved?: string;
  outOfScope: boolean;
} {
  if (raw.startsWith('~/') || path.isAbsolute(raw)) {
    const abs = raw.startsWith('~/') ? undefined : path.resolve(raw);
    if (!abs) return { outOfScope: true };
    const rel = path.relative(project, abs);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return { outOfScope: true };
    return { resolved: abs, outOfScope: false };
  }
  const near = scopedPath(project, baseDir, raw);
  if (near) return { resolved: near, outOfScope: false };
  const fromProject = scopedPath(project, project, raw);
  if (fromProject) return { resolved: fromProject, outOfScope: false };
  return { outOfScope: true };
}

function matchesLiteralFilter(itemName: string, relativePath: string, patterns: readonly string[], mode: 'exclude' | 'include_entry' | 'include_inherit'): boolean {
  const normalized = relativePath.split(path.sep).join('/');
  for (const pattern of patterns) {
    if (!pattern) continue;
    if (mode === 'include_entry') {
      if (pattern.startsWith('/') || pattern.split('/').includes('..')) continue;
      if (pattern === itemName || normalized === pattern) return true;
      continue;
    }
    if (!pattern.includes('/')) {
      if (itemName === pattern) return true;
      continue;
    }
    if (pattern.startsWith('/')) {
      if (('/' + normalized).endsWith(pattern)) return true;
    } else if (normalized.endsWith(pattern)) {
      return true;
    }
  }
  return false;
}

function parseAntigravityHooksFile(file: Source, facts: NativeFact[], hooks: Hook[]): Record<string, unknown> | undefined {
  let value: unknown;
  let duplicateKeys = false;
  if (file.text !== undefined) {
    const parsed = parseJsonStrict(file.text);
    if (parsed.ok) value = parsed.value;
    else if (parsed.reason === 'duplicate_keys') duplicateKeys = true;
  }
  if (!object(value) || duplicateKeys) {
    const state = file.state === 'present' && !duplicateKeys ? 'invalid' : 'unknown';
    facts.push(nativeFact(
      file,
      state,
      state === 'invalid'
        ? 'Antigravity hooks.json has invalid syntax.'
        : duplicateKeys
          ? 'The agent interpretation of repeated JSON keys in hooks.json is unconfirmed.'
          : 'Antigravity hooks.json could not be read.',
    ));
    return undefined;
  }

  let hasInvalid = false;
  let offset = 0;
  const hookDir = path.dirname(file.source);
  for (const [hookName, spec] of Object.entries(value)) {
    if (!object(spec)) {
      hasInvalid = true;
      hooks.push({
        source: file,
        name: hookName,
        offset,
        target: { command: '', knownCwd: true, cwd: hookDir },
        valid: false,
        supported: false,
      });
      continue;
    }
    if (spec.enabled !== undefined && typeof spec.enabled !== 'boolean') {
      hasInvalid = true;
    }
    for (const [event, payload] of Object.entries(spec)) {
      if (event === 'enabled') continue;
      const supported = ANTIGRAVITY_HOOK_EVENTS.has(event);
      if (!Array.isArray(payload)) {
        hasInvalid = true;
        hooks.push({
          source: file,
          name: `${hookName}/${event}`,
          offset,
          target: { command: '', knownCwd: true, cwd: hookDir },
          valid: false,
          supported,
        });
        continue;
      }
      if (ANTIGRAVITY_TOOL_HOOK_EVENTS.has(event)) {
        for (const [g, group] of payload.slice(0, 32).entries()) {
          if (!object(group) || (group.matcher !== undefined && typeof group.matcher !== 'string') || !Array.isArray(group.hooks)) {
            hasInvalid = true;
            hooks.push({
              source: file,
              name: `${hookName}/${event}/${g + 1}`,
              offset,
              target: { command: '', knownCwd: true, cwd: hookDir },
              valid: false,
              supported,
            });
            continue;
          }
          for (const [i, handler] of group.hooks.slice(0, 32).entries()) {
            const parsedHandler = validateHookHandler(handler, file, hookDir, `${hookName}/${event}/${g + 1}/${i + 1}`, supported, offset);
            offset = parsedHandler.offset;
            if (!parsedHandler.hook.valid) hasInvalid = true;
            hooks.push(parsedHandler.hook);
          }
        }
      } else {
        for (const [i, handler] of payload.slice(0, 32).entries()) {
          const parsedHandler = validateHookHandler(handler, file, hookDir, `${hookName}/${event}/${i + 1}`, supported, offset);
          offset = parsedHandler.offset;
          if (!parsedHandler.hook.valid) hasInvalid = true;
          hooks.push(parsedHandler.hook);
        }
      }
    }
  }

  facts.push(nativeFact(
    file,
    hasInvalid ? 'invalid' : 'present',
    hasInvalid
      ? 'Antigravity hooks.json contains invalid hook definitions.'
      : 'Antigravity hooks.json is valid. Workspace hooks fail open by default and runtime triggering is unconfirmed.',
  ));
  return value;
}

function validateHookHandler(
  handler: unknown,
  file: Source,
  hookDir: string,
  name: string,
  supported: boolean,
  offset: number,
): { hook: Hook; offset: number } {
  const type = object(handler) ? (handler.type ?? 'command') : undefined;
  const command = object(handler) && typeof handler.command === 'string' ? handler.command : undefined;
  const timeoutOk = !object(handler) || handler.timeout === undefined ||
    (typeof handler.timeout === 'number' && Number.isInteger(handler.timeout) && handler.timeout > 0);
  const valid = Boolean(object(handler) && type === 'command' && command?.trim() && timeoutOk);
  let nextOffset = offset;
  if (command && file.text) {
    nextOffset = Math.max(nextOffset, file.text.indexOf(command, offset));
  }
  const hook: Hook = {
    source: file,
    name,
    offset: nextOffset,
    command,
    target: { command: command ?? '', knownCwd: true, cwd: hookDir },
    valid,
    supported,
  };
  return { hook, offset: command ? nextOffset + command.length : nextOffset };
}

function parseAntigravityMcpFile(file: Source, facts: NativeFact[]): Record<string, unknown> | undefined {
  let value: unknown;
  let duplicateKeys = false;
  if (file.text !== undefined) {
    const parsed = parseJsonStrict(file.text);
    if (parsed.ok) value = parsed.value;
    else if (parsed.reason === 'duplicate_keys') duplicateKeys = true;
  }
  if (!object(value) || duplicateKeys) {
    const state = file.state === 'present' && !duplicateKeys ? 'invalid' : 'unknown';
    facts.push(nativeFact(
      file,
      state,
      state === 'invalid'
        ? 'Antigravity mcp_config.json has invalid syntax.'
        : duplicateKeys
          ? 'The agent interpretation of repeated JSON keys in mcp_config.json is unconfirmed.'
          : 'Antigravity mcp_config.json could not be read.',
    ));
    return undefined;
  }

  const servers = value.mcpServers;
  if (!object(servers)) {
    facts.push(nativeFact(file, 'invalid', 'Antigravity mcp_config.json must define an mcpServers object.'));
    return value;
  }
  let invalidReason: string | undefined;
  for (const [serverName, entry] of Object.entries(servers)) {
    if (!object(entry)) {
      invalidReason = `MCP server "${serverName}" must be an object.`;
      break;
    }
    const hasCommand = typeof entry.command === 'string' && entry.command.trim().length > 0;
    const rawUrl = typeof entry.url === 'string' ? entry.url : typeof entry.serverUrl === 'string' ? entry.serverUrl : undefined;
    const hasUrl = Boolean(rawUrl && /^https?:\/\//i.test(rawUrl));
    if (entry.transport === 'sse' || (rawUrl && /\/sse(?:[?#]|$)/i.test(rawUrl))) {
      invalidReason = `MCP server "${serverName}" uses legacy HTTP+SSE transport, which Antigravity does not support; use Streamable HTTP or a stdio bridge.`;
      break;
    }
    if (!hasCommand && !hasUrl) {
      invalidReason = `MCP server "${serverName}" must declare a valid stdio command or Streamable HTTP url.`;
      break;
    }
    if (entry.args !== undefined && (!Array.isArray(entry.args) || entry.args.some(arg => typeof arg !== 'string'))) {
      invalidReason = `MCP server "${serverName}" has invalid args.`;
      break;
    }
    if (entry.env !== undefined && !object(entry.env)) {
      invalidReason = `MCP server "${serverName}" has invalid env.`;
      break;
    }
  }
  facts.push(nativeFact(
    file,
    invalidReason ? 'invalid' : 'present',
    invalidReason ?? 'Antigravity MCP server configuration is valid.',
  ));
  return value;
}

function discoverWorkspacePlugins(
  files: Files,
  scope: Scope,
  root: string,
  facts: NativeFact[],
  records: AgentConfiguration[],
): DiscoveredPlugin[] {
  const plugins: DiscoveredPlugin[] = [];
  const seenDirs = new Set<string>();

  const inspectPluginDir = (dir: string, name: string) => {
    if (seenDirs.has(dir)) return;
    let manifest: Source | undefined;
    for (const rel of ANTIGRAVITY_PLUGIN_MANIFESTS) {
      const candidate = files.file(path.join(dir, rel));
      if (candidate.state !== 'missing') {
        manifest = candidate;
        break;
      }
    }
    if (!manifest) return;
    seenDirs.add(dir);
    let parsedValue: unknown;
    let duplicateKeys = false;
    if (manifest.text !== undefined) {
      const parsed = parseJsonStrict(manifest.text);
      if (parsed.ok) parsedValue = parsed.value;
      else if (parsed.reason === 'duplicate_keys') duplicateKeys = true;
    }
    if (!object(parsedValue) || duplicateKeys) {
      const state = manifest.state === 'present' && !duplicateKeys ? 'invalid' : 'unknown';
      facts.push(nativeFact(
        manifest,
        state,
        state === 'invalid'
          ? 'Antigravity plugin manifest has invalid JSON syntax.'
          : 'Antigravity plugin manifest could not be verified.',
      ));
      return;
    }
    const disabled = parsedValue.disabled === true;
    const validName = parsedValue.name === undefined || (typeof parsedValue.name === 'string' && parsedValue.name.trim().length > 0);
    const validDisabled = parsedValue.disabled === undefined || typeof parsedValue.disabled === 'boolean';
    records.push({ value: parsedValue, source: manifest, ...(!validName || !validDisabled ? { invalid: !validName ? 'name' : 'disabled' } : {}) });
    facts.push(nativeFact(
      manifest,
      validName && validDisabled ? 'present' : 'invalid',
      validName && validDisabled
        ? 'Antigravity plugin manifest is valid.'
        : 'Antigravity plugin manifest contains invalid fields.',
    ));

    // Native plugins must place hooks.json at the plugin root rather than hooks/hooks.json.
    const nestedHooks = files.file(path.join(dir, 'hooks', 'hooks.json'));
    const rootHooks = files.file(path.join(dir, 'hooks.json'));
    if (nestedHooks.state !== 'missing' && rootHooks.state === 'missing') {
      facts.push(nativeFact(
        nestedHooks,
        'invalid',
        'Native Antigravity plugins must place hooks.json at the plugin root rather than hooks/hooks.json.',
      ));
    }

    plugins.push({
      name: typeof parsedValue.name === 'string' && parsedValue.name.trim() ? parsedValue.name.trim() : name,
      dir,
      manifest,
      disabled,
    });
  };

  const chain = ancestors(root, scope.cwd);
  for (let i = chain.length - 1; i >= 0; i--) {
    const dir = chain[i]!;
    for (const custRoot of ANTIGRAVITY_CUSTOMIZATION_ROOTS) {
      const pluginsDir = path.join(dir, custRoot, 'plugins');
      const list = files.list(pluginsDir);
      for (const sub of list?.directories ?? []) {
        inspectPluginDir(path.join(pluginsDir, sub), sub);
      }

      const pluginsJson = files.file(path.join(dir, custRoot, 'plugins.json'));
      if (pluginsJson.state === 'missing') continue;
      const parsed = pluginsJson.text !== undefined ? parseJsonStrict(pluginsJson.text) : undefined;
      const config = parsed?.ok ? parseJsonConfigEntries(parsed.value) : undefined;
      if (!parsed?.ok || !config) {
        facts.push(nativeFact(
          pluginsJson,
          pluginsJson.state === 'present' ? 'invalid' : 'unknown',
          pluginsJson.state === 'present'
            ? 'Antigravity plugins.json has invalid structure.'
            : 'Antigravity plugins.json could not be read.',
        ));
        continue;
      }
      let outOfScope = false;
      for (const entry of config.entries) {
        const target = resolveDeclaredPath(scope.project, dir, entry.path);
        if (target.outOfScope || !target.resolved) {
          outOfScope = true;
          continue;
        }
        const entryList = files.list(target.resolved);
        for (const sub of entryList?.directories ?? []) {
          const subPath = path.join(target.resolved, sub);
          const rel = path.relative(target.resolved, subPath);
          if (entry.include_only && !matchesLiteralFilter(sub, rel, entry.include_only, 'include_entry')) continue;
          if (entry.exclude && matchesLiteralFilter(sub, rel, entry.exclude, 'exclude')) continue;
          inspectPluginDir(subPath, sub);
        }
      }
      for (const inherited of config.inherits) {
        const target = resolveDeclaredPath(scope.project, dir, inherited.path);
        if (target.outOfScope || !target.resolved) outOfScope = true;
      }
      records.push({ value: parsed.value as Record<string, unknown>, source: pluginsJson });
      facts.push(nativeFact(
        pluginsJson,
        outOfScope ? 'unknown' : 'present',
        outOfScope
          ? 'Antigravity plugins.json is valid, but referenced paths outside the authorized workspace scope are unconfirmed.'
          : 'Antigravity plugins.json is valid.',
      ));
    }
  }
  return plugins;
}

function parseAntigravityConfiguration(files: Files, scope: Scope): {
  records: AgentConfiguration[];
  facts: NativeFact[];
  hooks: Hook[];
} {
  const records: AgentConfiguration[] = [];
  const facts: NativeFact[] = [];
  const hooks: Hook[] = [];
  const { root } = resolveAntigravityProjectRoot(files, scope);

  for (const dir of ancestors(root, scope.cwd)) {
    for (const custRoot of ANTIGRAVITY_CUSTOMIZATION_ROOTS) {
      const base = path.join(dir, custRoot);
      const hooksFile = files.file(path.join(base, 'hooks.json'));
      if (hooksFile.state !== 'missing') {
        const parsed = parseAntigravityHooksFile(hooksFile, facts, hooks);
        if (parsed) records.push({ value: parsed, source: hooksFile });
      }
      const mcpFile = files.file(path.join(base, 'mcp_config.json'));
      if (mcpFile.state !== 'missing') {
        const parsed = parseAntigravityMcpFile(mcpFile, facts);
        if (parsed) records.push({ value: parsed, source: mcpFile });
      }
      for (const manifestName of ['rules.json', 'skills.json'] as const) {
        const cfgFile = files.file(path.join(base, manifestName));
        if (cfgFile.state === 'missing') continue;
        const parsed = cfgFile.text !== undefined ? parseJsonStrict(cfgFile.text) : undefined;
        const config = parsed?.ok ? parseJsonConfigEntries(parsed.value) : undefined;
        if (!parsed?.ok || !config) {
          facts.push(nativeFact(
            cfgFile,
            cfgFile.state === 'present' ? 'invalid' : 'unknown',
            cfgFile.state === 'present'
              ? `Antigravity ${manifestName} has invalid structure.`
              : `Antigravity ${manifestName} could not be read.`,
          ));
          continue;
        }
        const hasExternal = [...config.entries, ...config.inherits]
          .some(entry => resolveDeclaredPath(scope.project, dir, entry.path).outOfScope);
        records.push({ value: parsed.value as Record<string, unknown>, source: cfgFile });
        facts.push(nativeFact(
          cfgFile,
          hasExternal ? 'unknown' : 'present',
          hasExternal
            ? `Antigravity ${manifestName} is valid, but paths outside the authorized workspace scope are unconfirmed.`
            : `Antigravity ${manifestName} is valid.`,
        ));
      }
    }
  }

  const plugins = discoverWorkspacePlugins(files, scope, root, facts, records);
  for (const plugin of plugins) {
    if (plugin.disabled) continue;
    const pluginHooks = files.file(path.join(plugin.dir, 'hooks.json'));
    if (pluginHooks.state !== 'missing') {
      const parsed = parseAntigravityHooksFile(pluginHooks, facts, hooks);
      if (parsed) records.push({ value: parsed, source: pluginHooks });
    }
    const pluginMcp = files.file(path.join(plugin.dir, 'mcp_config.json'));
    if (pluginMcp.state !== 'missing') {
      const parsed = parseAntigravityMcpFile(pluginMcp, facts);
      if (parsed) records.push({ value: parsed, source: pluginMcp });
    }
  }

  return { records, facts, hooks };
}

export const antigravityRuleImports: ImportResolver = (files, project, roots) => {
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
      const targets: string[] = [];
      for (const match of candidate.matchAll(/@\[[^\]]*\]\(([^)\s]+)\)/g)) {
        if (match[1]) targets.push(match[1]);
      }
      const withoutBracketed = candidate.replace(/@\[[^\]]*\]\([^)\s]+\)/g, ' ');
      for (const match of withoutBracketed.matchAll(/(?:^|\s)@([^\s,;)]+)/g)) {
        const name = match[1];
        if (name && /[./$~]/.test(name)) targets.push(name);
      }

      for (const rawTarget of targets) {
        const target = /^[\w./-]+$/.test(rawTarget) ? scopedPath(project, path.dirname(file.source), rawTarget) : undefined;
        const next = target ? files.file(target) : undefined;
        const cycle = target && [...stack, file.source].includes(target);
        const atLimit = stack.length >= 4;
        const state = cycle ? 'invalid' : atLimit || !next ? 'unknown' : next.state;
        const item = nativeFact(
          file,
          state,
          cycle
            ? 'The Antigravity rule include chain contains a cycle.'
            : state === 'missing'
              ? 'The Antigravity rule include target is absent.'
              : state === 'present'
                ? 'The Antigravity rule include target is readable.'
                : 'The Antigravity rule include requires more scope, approval, or evidence.',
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

function isModelDecisionRule(file: Source): boolean {
  if (!file.text) return false;
  const fm = extractYamlFrontmatter(file.text);
  return Boolean(fm.present && fm.valid && fm.data?.trigger === 'model_decision');
}

function discoverAntigravityInstructions(files: Files, scope: Scope): InstructionDiscovery {
  const { root, uncertain: rootUncertain, gap: rootGap } = resolveAntigravityProjectRoot(files, scope);
  const instructions: Source[] = [];
  const observed: Source[] = [];
  const equivalent = new Map<string, string>();
  const dependencies: Source[] = [];
  const truncated = new Set<string>();
  const reasons = new Map<string, string>();
  const gaps: string[] = [];
  if (rootGap) gaps.push(rootGap);

  const seenPaths = new Set<string>();
  let uncertain = rootUncertain;
  let alwaysOnBytes = 0;

  const admitRule = (file: Source, alwaysOn: boolean) => {
    if (seenPaths.has(file.source)) return;
    seenPaths.add(file.source);
    observed.push(file);
    if (file.state === 'unknown') {
      uncertain = true;
      gaps.push(`Antigravity rule file ${file.source} could not be read.`);
      return;
    }
    if (!file.text?.trim()) return;
    const includeResult = antigravityRuleImports(files, scope.project, [file]);
    let expandedBytes = utf8ByteLength(file.text);
    for (const extra of includeResult.sources.slice(1)) {
      dependencies.push(extra);
      if (extra.text) expandedBytes += utf8ByteLength(extra.text);
    }
    if (includeResult.facts.some(fact => fact.state === 'unknown')) {
      uncertain = true;
    }
    if (expandedBytes > ANTIGRAVITY_DEFAULT_INSTRUCTION_MAX_BYTES) {
      truncated.add(file.source);
      reasons.set(
        file.source,
        `Rule exceeds the 24,000-byte per-file Antigravity cap (${expandedBytes} bytes) and will be truncated on line boundaries.`,
      );
      expandedBytes = ANTIGRAVITY_DEFAULT_INSTRUCTION_MAX_BYTES;
    }
    if (alwaysOn) alwaysOnBytes += expandedBytes;
    instructions.push(file);
  };

  for (const dir of ancestors(root, scope.cwd)) {
    for (const name of ANTIGRAVITY_INSTRUCTION_FILES) {
      const file = files.file(path.join(dir, name));
      if (file.state !== 'missing') admitRule(file, true);
      else observed.push(file);
    }
    for (const custRoot of ANTIGRAVITY_CUSTOMIZATION_ROOTS) {
      const rulesDir = path.join(dir, custRoot, 'rules');
      const list = files.list(rulesDir);
      for (const entry of (list?.files ?? []).filter(name => name.endsWith('.md')).sort()) {
        const file = files.file(path.join(rulesDir, entry));
        admitRule(file, !isModelDecisionRule(file));
      }
      const rulesJson = files.file(path.join(dir, custRoot, 'rules.json'));
      if (rulesJson.state !== 'missing') {
        dependencies.push(rulesJson);
        const parsed = rulesJson.text !== undefined ? parseJsonStrict(rulesJson.text) : undefined;
        const cfg = parsed?.ok ? parseJsonConfigEntries(parsed.value) : undefined;
        if (!cfg || [...cfg.entries, ...cfg.inherits].some(e => resolveDeclaredPath(scope.project, dir, e.path).outOfScope)) {
          uncertain = true;
          gaps.push(`Antigravity rules.json at ${rulesJson.source} includes unconfirmed or external entries.`);
        }
      }
    }
  }

  const pluginFacts: NativeFact[] = [];
  const pluginRecords: AgentConfiguration[] = [];
  const plugins = discoverWorkspacePlugins(files, scope, root, pluginFacts, pluginRecords);
  for (const plugin of plugins) {
    if (plugin.disabled) continue;
    const pluginRulesDir = path.join(plugin.dir, 'rules');
    const list = files.list(pluginRulesDir);
    for (const entry of (list?.files ?? []).filter(name => name.endsWith('.md')).sort()) {
      const file = files.file(path.join(pluginRulesDir, entry));
      admitRule(file, !isModelDecisionRule(file));
    }
  }

  // Approximate token check for Antigravity's 20,000-token always-on rules budget.
  const estimatedTokens = Math.ceil(alwaysOnBytes / 4);
  if (estimatedTokens >= Math.floor(ANTIGRAVITY_DEFAULT_RULES_TOKEN_BUDGET * 0.85)) {
    uncertain = true;
    gaps.push(
      `Always-on rules are estimated at ~${estimatedTokens} tokens against Antigravity's 20,000-token aggregate rules budget; over-budget rules are demoted to path pointers and exact tokenization is unconfirmed statically.`,
    );
  }

  return {
    instructions,
    observed,
    equivalent,
    dependencies,
    truncated,
    shadowedBy: new Map(),
    reasons: reasons.size ? reasons : undefined,
    gaps: gaps.length ? gaps : undefined,
    uncertain,
  };
}

interface ValidatedSkill {
  file: Source;
  origin: SkillRoot['origin'];
  tier: 'workspace' | 'declared' | 'plugin';
  skillName: string;
  fact: NativeFact;
}

function discoverAntigravitySkills(files: Files, scope: Scope, sourceRoots: string[]): SkillDiscoveryResult {
  const { root, gap: rootGap } = resolveAntigravityProjectRoot(files, scope);
  const sources: Source[] = [];
  const facts: NativeFact[] = [];
  const roots: SkillRoot[] = [];
  const overrides: Array<[string, string]> = [];
  const invocation = new Map<string, { userInvocable: boolean; modelInvocable: boolean }>();
  const gaps: string[] = [];
  if (rootGap) gaps.push(rootGap);
  gaps.push('Global ~/.gemini/config/ and built-in Antigravity skills are outside the authorized workspace scope and are unconfirmed.');

  const manifests = new Set<string>();
  const validCandidates: ValidatedSkill[] = [];
  const scannedDirs = new Set<string>();

  const scanSkillRoot = (
    directory: string,
    origin: SkillRoot['origin'],
    tier: 'workspace' | 'declared' | 'plugin',
    filters?: { includeOnly?: readonly string[]; exclude?: readonly string[]; includeMode?: 'include_entry' | 'include_inherit' },
  ) => {
    const key = `${directory}:${origin}:${tier}`;
    if (scannedDirs.has(key)) return;
    scannedDirs.add(key);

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
        'The Antigravity Skill root could not be fully scanned.',
      ));
    }

    for (const sub of (inventory?.directories ?? []).slice().sort()) {
      const subPath = path.join(directory, sub);
      const rel = path.relative(directory, subPath);
      if (filters?.includeOnly && !matchesLiteralFilter(sub, rel, filters.includeOnly, filters.includeMode ?? 'include_entry')) continue;
      if (filters?.exclude && matchesLiteralFilter(sub, rel, filters.exclude, 'exclude')) continue;

      const file = files.file(path.join(subPath, 'SKILL.md'));
      if (file.state === 'missing' || manifests.has(file.source)) continue;
      manifests.add(file.source);

      if (file.state !== 'present' || file.text === undefined) {
        facts.push(nativeFact(file, 'unknown', 'The Skill manifest is unreadable.'));
        continue;
      }

      const fm = extractYamlFrontmatter(file.text);
      const metadata = fm.present && fm.valid ? fm.data : undefined;
      const skillName = typeof metadata?.name === 'string' ? metadata.name.trim() : undefined;
      const description = typeof metadata?.description === 'string' ? metadata.description.trim() : undefined;
      const valid = Boolean(
        metadata &&
        skillName &&
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skillName) &&
        skillName.length <= 64 &&
        description &&
        description.length <= 1024,
      );

      if (!valid || !skillName) {
        facts.push(nativeFact(
          file,
          'invalid',
          'Antigravity SKILL.md requires valid YAML frontmatter with kebab-case name and non-empty description.',
        ));
        sources.push(file);
        continue;
      }

      invocation.set(file.source, { userInvocable: true, modelInvocable: true });
      const fact = nativeFact(file, 'present', 'The Antigravity Skill frontmatter is valid.');
      facts.push(fact);
      sources.push(file);
      validCandidates.push({ file, origin, tier, skillName, fact });
    }
  };

  // Tier 1: Workspace hierarchical discovery walking from cwd upward to repo root.
  const chain = ancestors(root, scope.cwd);
  for (let i = chain.length - 1; i >= 0; i--) {
    const dir = chain[i]!;
    for (const custRoot of ANTIGRAVITY_CUSTOMIZATION_ROOTS) {
      const skillsDir = path.join(dir, custRoot, 'skills');
      if (custRoot === '.agents' || files.reference(skillsDir).directory) {
        scanSkillRoot(skillsDir, 'agent', 'workspace');
      }
    }
  }

  // Tier 2: Declared skills.json entries and inherits (within authorized workspace scope).
  const visitedConfig = new Set<string>();
  const visitSkillsConfig = (configFile: Source, baseDir: string, inheritedInclude?: readonly string[], inheritedExclude?: readonly string[]) => {
    if (visitedConfig.has(configFile.source) || configFile.state !== 'present' || !configFile.text) return;
    visitedConfig.add(configFile.source);
    const parsed = parseJsonStrict(configFile.text);
    const cfg = parsed.ok ? parseJsonConfigEntries(parsed.value) : undefined;
    if (!cfg) return;
    for (const inherited of cfg.inherits) {
      const target = resolveDeclaredPath(scope.project, baseDir, inherited.path);
      if (target.outOfScope || !target.resolved) {
        gaps.push(`Declared skills.json inherit "${inherited.path}" is outside the authorized workspace scope.`);
        continue;
      }
      visitSkillsConfig(files.file(target.resolved), path.dirname(target.resolved), inherited.include_only, inherited.exclude);
    }
    for (const entry of cfg.entries) {
      const target = resolveDeclaredPath(scope.project, baseDir, entry.path);
      if (target.outOfScope || !target.resolved) {
        gaps.push(`Declared skills.json entry "${entry.path}" is outside the authorized workspace scope.`);
        continue;
      }
      const combinedExclude = [...(inheritedExclude ?? []), ...(entry.exclude ?? [])];
      scanSkillRoot(target.resolved, 'agent', 'declared', {
        includeOnly: entry.include_only ?? inheritedInclude,
        includeMode: entry.include_only ? 'include_entry' : inheritedInclude ? 'include_inherit' : undefined,
        exclude: combinedExclude.length ? combinedExclude : undefined,
      });
    }
  };

  for (let i = chain.length - 1; i >= 0; i--) {
    const dir = chain[i]!;
    for (const custRoot of ANTIGRAVITY_CUSTOMIZATION_ROOTS) {
      const cfgFile = files.file(path.join(dir, custRoot, 'skills.json'));
      if (cfgFile.state !== 'missing') visitSkillsConfig(cfgFile, dir);
    }
  }

  // Tier 3: Skills bundled in enabled workspace plugins.
  const pluginFacts: NativeFact[] = [];
  const pluginRecords: AgentConfiguration[] = [];
  const plugins = discoverWorkspacePlugins(files, scope, root, pluginFacts, pluginRecords);
  for (const plugin of plugins) {
    if (plugin.disabled) continue;
    const pluginSkillsDir = path.join(plugin.dir, 'skills');
    if (files.reference(pluginSkillsDir).directory) {
      scanSkillRoot(pluginSkillsDir, 'agent', 'plugin');
    }
  }

  for (const directory of sourceRoots) {
    scanSkillRoot(directory, 'source', 'workspace');
  }

  // Pass 2: Resolve duplicate names strictly among valid native candidates.
  const winners = new Map<string, ValidatedSkill>();
  for (const candidate of validCandidates) {
    if (candidate.origin !== 'agent') continue;
    const prior = winners.get(candidate.skillName);
    if (!prior) {
      winners.set(candidate.skillName, candidate);
      continue;
    }
    overrides.push([prior.file.source, candidate.file.source]);
    const reason = prior.tier === 'workspace' && candidate.tier !== 'workspace'
      ? ' Workspace hierarchical Skill discovery takes precedence over this declared or plugin Skill.'
      : ' Another higher-priority valid Antigravity Skill with the same name takes precedence.';
    candidate.fact.detail += reason;
    candidate.fact.evidence.push(evidence(prior.file));
  }

  return { facts, sources, roots, overrides, invocation, gaps };
}

function observeAntigravityTask(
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
      evidence: [...(target ? [evidence(target.source)] : []), ...receipt('Selected version-bound Antigravity hook observation.')],
    });
  }
  for (const operation of task.operations) {
    if (!operation) continue;
    const policy = object(observed?.permissions) ? observed.permissions[operation] : undefined;
    const value = object(policy) && typeof policy.source === 'string' ? policy.decision : undefined;
    const decision = value === 'allow' || value === 'deny' || value === 'ask' ? value : undefined;
    const configuredEvidence: Evidence[] = config.map(item => ({
      ...evidence(item.source),
      detail: 'Static Antigravity configuration only; runtime permissions are unconfirmed.',
    }));
    result.push({
      kind: 'policy',
      operation,
      decision,
      evidence: [
        ...configuredEvidence,
        ...receipt(decision && object(policy)
          ? 'Observed policy source: ' + String(policy.source).slice(0, 240)
          : 'Selected Antigravity policy observation.'),
      ],
    });
  }
  return result;
}

export const antigravityStaticAdapter: StaticAgentAdapter = {
  instructionTarget: 'AGENTS.md',
  skillDirectories: ANTIGRAVITY_SKILL_DIRS,
  surface: 'antigravity.workspace@1',
  supportsOverlay: false,
  matches(files, project, version) {
    return ANTIGRAVITY_CUSTOMIZATION_ROOTS.some(root =>
      files.reference(path.join(project, root, 'rules')).directory ||
      files.reference(path.join(project, root, 'hooks.json')).state === 'present' ||
      files.reference(path.join(project, root, 'plugins.json')).state === 'present' ||
      files.reference(path.join(project, root, 'skills.json')).state === 'present',
    ) || files.reference(path.join(project, 'GEMINI.md')).state === 'present' || Boolean(version);
  },
  matchesLayout(target) {
    return target === 'AGENTS.md' || target === 'GEMINI.md' ||
      (skillTarget.test(target) && ANTIGRAVITY_SKILL_DIRS.some(root => target.startsWith(root + '/')));
  },
  skillConflict(target, others) {
    return !target.startsWith('.agents/skills/') && [...others].some(file => file.startsWith('.agents/skills/'));
  },
  imports: antigravityRuleImports,
  configuration: parseAntigravityConfiguration,
  instructions: discoverAntigravityInstructions,
  skills: discoverAntigravitySkills,
  observe: observeAntigravityTask,
};
