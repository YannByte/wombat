import {scanSkillRoot as readRoot} from '@wombat/workspace';
import {extractYamlFrontmatter} from '@wombat/workspace';
import path from 'node:path';
import {instructionImports} from '@wombat/workspace';
import {
  ancestors, nearestGitRoot, skillOverrides, nativeFact, object, scopedPath, skillTarget,
  type Files,
  type NativeFact, type Scope,
  type SkillDiscoveryResult, type SkillRoot, type Source, type StaticAgentAdapter,
} from '@wombat/workspace';
import { parseJsonStrict } from '@wombat/agent-support';

export const ANTIGRAVITY_CUSTOMIZATION_ROOTS = ['.agents', '.agent', '_agents', '_agent'] as const;
export const ANTIGRAVITY_SKILL_DIRS = ['.agents/skills', '.agent/skills', '_agents/skills', '_agent/skills'] as const;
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

export function resolveAntigravityProjectRoot(files:Files,scope:Scope){
  return nearestGitRoot(files,scope,'Antigravity');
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

function discoverWorkspacePlugins(
  files: Files,
  scope: Scope,
  root: string,
  facts: NativeFact[],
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
    facts.push(nativeFact(
      manifest,
      validName && validDisabled ? 'present' : 'invalid',
      validName && validDisabled
        ? 'Antigravity plugin manifest is valid.'
        : 'Antigravity plugin manifest contains invalid fields.',
    ));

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

export const antigravityRuleImports=instructionImports('Antigravity rule include',true);

interface ValidatedSkill {
  file: Source;
  tier: 'workspace' | 'declared' | 'plugin';
  skillName: string;
  fact: NativeFact;
}

function discoverAntigravitySkills(files: Files, scope: Scope): SkillDiscoveryResult {
  const { root, gap: rootGap } = resolveAntigravityProjectRoot(files, scope);
  const sources: Source[] = [];
  const facts: NativeFact[] = [];
  const roots: SkillRoot[] = [];
  const invocation = new Map<string, { userInvocable: boolean; modelInvocable: boolean }>();
  const gaps: string[] = [];
  if (rootGap) gaps.push(rootGap);
  gaps.push('Global ~/.gemini/config/ and built-in Antigravity skills are outside the authorized workspace scope and are unconfirmed.');

  const manifests = new Set<string>();
  const validCandidates: ValidatedSkill[] = [];
  const scannedDirs = new Set<string>();

  const scanSkillRoot = (
    directory: string,
    tier: 'workspace' | 'declared' | 'plugin',
    filters?: { includeOnly?: readonly string[]; exclude?: readonly string[]; includeMode?: 'include_entry' | 'include_inherit' },
  ) => {
    const key = `${directory}:${tier}`;
    if (scannedDirs.has(key)) return;
    scannedDirs.add(key);

    const inventory=readRoot(files,scope,directory,roots,facts,'The Antigravity Skill root could not be fully scanned.');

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
      validCandidates.push({ file, tier, skillName, fact });
    }
  };

  // Tier 1: Workspace hierarchical discovery walking from cwd upward to repo root.
  const chain = ancestors(root, scope.cwd);
  for (let i = chain.length - 1; i >= 0; i--) {
    const dir = chain[i]!;
    for (const custRoot of ANTIGRAVITY_CUSTOMIZATION_ROOTS) {
      const skillsDir = path.join(dir, custRoot, 'skills');
      if (custRoot === '.agents' || files.reference(skillsDir).directory) {
        scanSkillRoot(skillsDir, 'workspace');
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
      scanSkillRoot(target.resolved, 'declared', {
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
  const plugins = discoverWorkspacePlugins(files, scope, root, pluginFacts);
  for (const plugin of plugins) {
    if (plugin.disabled) continue;
    const pluginSkillsDir = path.join(plugin.dir, 'skills');
    if (files.reference(pluginSkillsDir).directory) {
      scanSkillRoot(pluginSkillsDir, 'plugin');
    }
  }


  const overrides=skillOverrides(validCandidates,(prior,candidate)=>prior.tier === 'workspace' && candidate.tier !== 'workspace'
      ? 'Workspace hierarchical Skill discovery takes precedence over this declared or plugin Skill.'
      : 'Another higher-priority valid Antigravity Skill with the same name takes precedence.');

  return { facts, sources, roots, overrides, invocation, gaps };
}

export const antigravityStaticAdapter: StaticAgentAdapter = {
  instructionTarget: 'AGENTS.md',
  skillDirectories: ANTIGRAVITY_SKILL_DIRS,
  surface: 'antigravity.workspace@2',
  supportsOverlay: false,
  matchesLayout(target) {
    return target === 'AGENTS.md' || target === 'GEMINI.md' ||
      (skillTarget.test(target) && ANTIGRAVITY_SKILL_DIRS.some(root => target.startsWith(root + '/')));
  },
  skillConflict(target, others) {
    return !target.startsWith('.agents/skills/') && [...others].some(file => file.startsWith('.agents/skills/'));
  },
  skills: discoverAntigravitySkills,
};
