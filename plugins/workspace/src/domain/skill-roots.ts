import path from 'node:path';
import {
  ancestors,
  evidence,
  nativeFact,
  type Scope,
  type Files,
  type NativeFact,
  type Source,
} from './workspace-inventory.js';
import type { SkillRoot, SkillDiscoveryResult } from '../ports/agent.js';
import { extractYamlFrontmatter, type FrontmatterResult } from './frontmatter.js';

export function scanSkillRoot(
  files: Files,
  scope: Scope,
  directory: string,
  origin: SkillRoot['origin'],
  roots: SkillRoot[],
  facts: NativeFact[],
  message = 'The Skill root could not be fully scanned.',
) {
  const inventory = files.list(directory);
  roots.push({
    agent: scope.agent,
    path: directory,
    origin,
    status: !inventory
      ? 'unconfirmed'
      : inventory.absent
        ? 'absent'
        : inventory.complete
          ? 'scanned'
          : 'partial',
  });
  if (!inventory || !inventory.complete || (origin === 'source' && inventory.absent)) {
    facts.push(
      nativeFact(
        { source: directory, state: 'unknown', detail: 'Discovery scope is unreadable.' },
        'unknown',
        message,
      ),
    );
  }
  return inventory;
}

// This directory layout is shared. Discovery precedence, accepted metadata
// and extra flat or filtered roots remain with the native adapters.
export function directorySkills(
  files: Files,
  scope: Scope,
  sourceRoots: string[],
  folder: string,
  accepts: (fm: FrontmatterResult | undefined, name: string) => boolean,
): SkillDiscoveryResult {
  const sources: Source[] = [];
  const facts: NativeFact[] = [];
  const roots: SkillRoot[] = [];
  const manifests = new Set<string>();
  const directories = new Map<string, SkillRoot['origin']>();
  for (const base of ancestors(scope.project, scope.cwd)) {
    directories.set(path.join(base, folder), 'agent');
  }
  for (const directory of sourceRoots) {
    if (!directories.has(directory)) directories.set(directory, 'source');
  }

  for (const [directory, origin] of directories) {
    const inventory = scanSkillRoot(files, scope, directory, origin, roots, facts);
    const bundles = (inventory?.directories ?? []).map((name) => ({
      name,
      entry: path.join(name, 'SKILL.md'),
    }));
    for (const { name, entry } of bundles) {
      const file = files.file(path.join(directory, entry));
      if (file.state === 'missing' || manifests.has(file.linkedTo ?? file.source)) continue;
      manifests.add(file.linkedTo ?? file.source);
      const fm = file.text !== undefined ? extractYamlFrontmatter(file.text) : undefined;
      const valid = accepts(fm, name);
      facts.push(
        nativeFact(
          file,
          file.state !== 'present' ? 'unknown' : valid ? 'present' : 'invalid',
          file.state !== 'present'
            ? 'The Skill manifest is unreadable.'
            : valid
              ? 'The Skill frontmatter is valid.'
              : 'The Skill frontmatter or supported name and description is invalid.',
        ),
      );
      if (file.text) sources.push(file);
    }
  }
  return { facts, sources, roots };
}

type SkillCandidate = { file: Source; skillName: string; origin: SkillRoot['origin']; fact: NativeFact };

export function skillOverrides<T extends SkillCandidate>(
  validated: readonly T[],
  reason: (prior: T, candidate: T) => string,
) {
  const winners = new Map<string, T>();
  const overrides: [string, string][] = [];
  for (const candidate of validated) {
    if (candidate.origin !== 'agent') continue;
    const prior = winners.get(candidate.skillName);
    if (!prior) {
      winners.set(candidate.skillName, candidate);
      continue;
    }
    overrides.push([prior.file.source, candidate.file.source]);
    candidate.fact.detail += ' ' + reason(prior, candidate);
    candidate.fact.evidence.push(evidence(prior.file));
  }
  return overrides;
}
