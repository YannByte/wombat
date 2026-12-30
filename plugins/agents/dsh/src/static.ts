import {scanSkillRoot} from '@wombat/workspace';
import {extractYamlFrontmatter} from '@wombat/workspace';
import path from 'node:path';
import {
  nearestGitRoot, skillOverrides, nativeFact, skillTarget,
  type Files,
  type NativeFact, type Scope, type SkillDiscoveryResult,
  type SkillRoot, type Source, type StaticAgentAdapter,
} from '@wombat/workspace';

const DSH_SKILL_DIRS = ['.dsh/skills', '.agents/skills'] as const;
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

/**
 * Resolve DSH's project root by walking upward from cwd to the authorized project root
 * looking for the nearest .git marker (directory or file). If none exists within the
 * authorized scope, fall back to cwd and flag an outer-boundary uncertainty if the
 * authorized scope does not reach the filesystem root.
 */
export function resolveDshProjectRoot(files:Files,scope:Scope){
  return nearestGitRoot(files,scope,'DSH');
}

interface ValidatedSkill {
  file: Source;
  rootDir: string;
  skillName: string;
  userInvocable: boolean;
  modelInvocable: boolean;
  fact: NativeFact;
}

function discoverDshSkills(files: Files, scope: Scope): SkillDiscoveryResult {
  const resolved = resolveDshProjectRoot(files, scope);
  const { root } = resolved;
  const preferredRoot = path.join(root, DSH_SKILL_DIRS[0]);
  const directories = new Set<string>();
  for (const folder of DSH_SKILL_DIRS) {
    directories.add(path.join(root, folder));
  }

  const roots: SkillRoot[] = [];
  const facts: NativeFact[] = [];
  const sources: Source[] = [];
  const invocation = new Map<string, { userInvocable: boolean; modelInvocable: boolean }>();
  const ignored = new Map<string, string>();
  const gaps: string[] = resolved.gap ? [resolved.gap] : [];
  const seenFiles = new Set<string>();
  const validCandidates: ValidatedSkill[] = [];

  // Pass 1: Discover and validate manifests before resolving duplicate-name precedence.
  for (const directory of directories) {
    const inventory=scanSkillRoot(files,scope,directory,roots,facts);

    const entries: { entry: string; flat: boolean }[] = [
      ...(inventory?.directories ?? []).slice().sort().map(name => ({ entry: path.join(name, 'SKILL.md'), flat: false })),
      ...(inventory?.files ?? []).filter(name => name.endsWith('.md')).sort().map(name => ({ entry: name, flat: true }))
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
        rootDir: directory,
        skillName,
        userInvocable,
        modelInvocable,
        fact: subject,
      });
    }
  }

  const overrides=skillOverrides(validCandidates,(prior,candidate)=>prior.rootDir === preferredRoot && candidate.rootDir !== preferredRoot
      ? 'The DSH-specific project root takes precedence over this shared Skill.'
      : 'Another valid DSH Skill with the same name takes precedence.');

  return { facts, sources, roots, overrides, invocation, ignored, gaps };
}

export const dshStaticAdapter: StaticAgentAdapter = {
  instructionTarget: 'AGENTS.md',
  skillDirectories: DSH_SKILL_DIRS,
  surface: 'dsh.workspace@3',
  supportsOverlay: false,
  matchesLayout(target) {
    return target === 'AGENTS.md' || (skillTarget.test(target) && DSH_SKILL_DIRS.some(root => target.startsWith(root + '/')));
  },
  skillConflict(target, others) {
    return target.startsWith('.agents/') && [...others].some(file => file.startsWith('.dsh/skills/'));
  },
  skills: discoverDshSkills,
};
