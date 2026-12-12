import path from 'node:path';
import { JSON_SCHEMA, load, Type } from 'js-yaml';
import { definition, evidence, lineAt, object, scopedPath } from '../../infra/workspace-inventory.js';
import type { FactState, Files, Source, Subject } from '../../infra/workspace-inventory.js';

import type { StaticHostProfile } from '../ports.js';

export const dshStatic = {
  // DSH ranks its own project root ahead of the shared project root.
  skillDirectories: ['.dsh/skills', '.agents/skills'],
  instructionFiles: ['AGENTS.md', 'CLAUDE.md', 'AGENTS.local.md', 'CLAUDE.local.md'],
} satisfies StaticHostProfile;

export function declaresDsh(manifest: unknown): boolean {
  return object(manifest) && (Object.hasOwn(manifest, 'dsh') ||
    object(manifest.engines) && Object.hasOwn(manifest.engines, 'dsh'));
}

function patchStructure(file: Source): { state: FactState; message: string } {
  if (file.state === 'missing') return { state: 'missing', message: 'The declared DSH bundle patch is absent.' };
  if (file.text === undefined) return { state: 'unknown', message: 'The declared DSH bundle patch could not be read.' };
  let dynamic = false;
  const expression = new Type('tag:yaml.org,2002:js', {
    kind: 'scalar',
    construct: (text: string) => { dynamic = true; return text; },
  });
  let patch: unknown;
  try { patch = load(file.text, { schema: JSON_SCHEMA.extend([expression]) }); }
  catch { return { state: 'invalid', message: 'The DSH bundle patch has invalid YAML.' }; }
  if (!Array.isArray(patch) || patch.some(entry => !object(entry) ||
      (Object.hasOwn(entry, 'insert') && (!Array.isArray(entry.insert) || entry.insert.some(row => !object(row)))))) {
    return { state: 'invalid', message: 'A DSH bundle patch must contain a YAML list of patch mappings with mapping-only insert lists.' };
  }
  return { state: 'present', message: dynamic
    ? 'The DSH bundle patch structure is valid. Embedded expressions were read as data.'
    : 'The DSH bundle patch structure is valid.' };
}

export function dshBundle(files: Files, project: string, manifest: Source, data: unknown): Subject[] {
  if (manifest.text !== undefined && !object(data)) {
    return [definition('config.structure', manifest, 'invalid', 'The package manifest must contain a JSON object.')];
  }
  const declaration = object(data) ? data.dsh : undefined;
  if (declaration === undefined) return [];
  const line = (key: string) => {
    const offset = manifest.text?.search(new RegExp('"' + key + '"\\s*:')) ?? -1;
    return offset < 0 ? undefined : lineAt(manifest.text ?? '', offset);
  };
  if (!object(declaration)) return [definition('config.structure', manifest, 'invalid', 'The DSH declaration must be an object.', 'dsh', line('dsh'))];
  if (!Object.hasOwn(declaration, 'bundle')) return [];
  const patch = object(declaration.bundle) ? declaration.bundle.patch : undefined;
  const entries: unknown[] = Array.isArray(patch) ? patch : [patch];
  const location = line('patch') ?? line('bundle');
  if (!entries.every((item): item is string => typeof item === 'string' && Boolean(item.trim()))) {
    return [definition('config.structure', manifest, 'invalid', 'dsh.bundle.patch must declare a path or a list of paths.', 'dsh.bundle.patch', location)];
  }
  return entries.map((entry, index) => {
    const locator = Array.isArray(patch) ? `dsh.bundle.patch/${index + 1}` : 'dsh.bundle.patch';
    const target = !entry.includes('\\') && !/^[\w+.-]+:/.test(entry) ? scopedPath(project, path.dirname(manifest.source), entry) : undefined;
    if (!target) return definition('config.structure', manifest, 'unknown', 'The declared DSH bundle patch path is outside the readable workspace scope.', locator, location);
    const file = files.reference(target);
    const { state, message } = file.directory ? { state: 'invalid' as const, message: 'The declared DSH bundle patch points to a directory.' } : patchStructure(file);
    const subject = definition('config.structure', manifest, state, message, locator, location);
    subject.evidence.push(evidence(file));
    return subject;
  });
}
