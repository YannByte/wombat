import path from 'node:path';
import { evidence, lineAt, object, scopedPath } from '../../infra/workspace-inventory.js';
import type { Files, Source, Scope, Subject } from '../../infra/workspace-inventory.js';
import type { Reference } from '../../infra/markdown.js';
import { makeTarget } from './make.js';

const plausible = (name: string) => /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]*$/.test(name);
const similarity = (name: string, other: string) => {
  const clean = (s: string) => s.toLowerCase().replace(/[-_:.]/g, '').replace(/ation$/, '');
  return name !== other && clean(name) === clean(other);
};
export function commandSubject(files: Files, scope: Scope, file: Source, reference: Reference, options: {
  rule: 'workflow.entry' | 'hook.target'; generated: ReadonlySet<string>; cwd?: string; guardFiles?: Source[];
}): Subject {
  const rule = options.rule;
  const subject = {
    rule, identity: file.source + '#' + reference.locator,
    evidence: [evidence(file, lineAt(file.text ?? '', reference.offset))],
  };
  const unknown = (message: string): Subject => ({ ...subject, state: 'unknown', message });
  const statement = reference.command;
  if (!reference.knownCwd) return unknown('The command working directory is unconfirmed.');
  if (/[\x00-\x1f`$;&|<>*?{}\\]/.test(statement)) return unknown('The command depends on dynamic shell syntax or arguments.');
  const base = options.cwd ?? scope.cwd;
  if (/^(?:g?make)(?:\s|$)/.test(statement)) return makeTarget(files, subject, base, statement, options.generated,
    rule === 'workflow.entry' && scope.cwd !== scope.project);
  const ambiguous = rule === 'workflow.entry' && base !== scope.project;
  const pkg = /^((?:corepack\s+pnpm|npm|pnpm)\s+run\s+)([a-zA-Z0-9_.:-]+)(?:\s|$)/.exec(statement);
  const script = /^(?:(?:bash|sh|node|python3?|pwsh)\s+)?((?:\.\/|[\w.-]+\/)[^ "'\s]+|[\w.-]+\.(?:sh|mjs|js|py|ps1|ts))(?:\s|$)/.exec(statement);
  if (!pkg && !script) return unknown('The command has no supported literal local target.');
  if (pkg) {
    const name = pkg[2]!;
    const source = files.file(path.join(base, 'package.json'));
    subject.evidence.push(evidence(source));
    if (source.state !== 'present') return unknown('The package directory or its script inventory is unconfirmed.');
    const data = files.json(source);
    if (!object(data) || (!object(data.scripts) && data.scripts !== undefined)) return unknown('The package script inventory could not be parsed.');
    const scripts = object(data.scripts) ? data.scripts : {};
    if (Object.hasOwn(scripts, name) && typeof scripts[name] === 'string') return { ...subject, state: 'present', message: 'Package script is declared.' };
    if (ambiguous) return unknown('The package script is absent in the selected working directory. The command working directory is unconfirmed.');
    if (options.generated.has(name)) return unknown('The package entry is expected to be generated.');
    const alternatives = Object.keys(scripts).filter(key => plausible(key) && typeof scripts[key] === 'string' && similarity(name, key));
    const replacement = alternatives.length === 1 && options.rule === 'workflow.entry' ? alternatives[0] : undefined;
    const offset = reference.offset + pkg[1]!.length;
    return { ...subject, state: 'missing', message: `Package script "${name}" is absent.`,
      ...(replacement && file.text?.slice(offset, offset + name.length) === name
        ? { edit: { file, start: offset, end: offset + name.length, replacement, guards: [source, ...(options.guardFiles ?? [])] } } : {}),
    };
  }
  const entry = script![1]!;
  const target = scopedPath(scope.project, base, entry);
  if (!target) return unknown('The script is outside the readable project scope.');
  if (options.generated.has(path.relative(scope.project, target).split(path.sep).join('/'))) return unknown('The target is expected to be generated.');
  const observed = files.file(target);
  if (observed.state === 'missing' && ambiguous) {
    return { ...subject, state: 'unknown', evidence: [...subject.evidence, evidence(observed)],
      message: 'The script is absent relative to the selected working directory. The command working directory is unconfirmed.' };
  }
  let edit: Subject['edit'];
  const prefix = statement.indexOf(entry);
  const start = reference.offset + prefix;
  if (observed.state === 'missing' && plausible(entry.replace(/^\.\//, '')) &&
      prefix >= 0 && file.text?.slice(start, start + entry.length) === entry) {
    const folder = path.dirname(target), desired = path.parse(target);
    const inventory = files.list(folder);
    const names = inventory?.complete ? inventory.files.filter(name => {
      const candidate = path.parse(name);
      return plausible(name) && candidate.ext === desired.ext && similarity(desired.name, candidate.name);
    }) : [];
    if (names.length === 1) {
      const candidate = files.file(path.join(folder, names[0]!));
      if (candidate.fingerprint) {
        const replacement = entry.slice(0, entry.lastIndexOf('/') + 1) + names[0];
        edit = { file, start, end: start + entry.length, replacement, guards: [candidate, ...(options.guardFiles ?? [])] };
      }
    }
  }
  return { ...subject, state: observed.state, evidence: [...subject.evidence, evidence(observed)],
    message: observed.state === 'present' ? 'The local script target exists.' :
      observed.state === 'missing' ? `Local script "${entry}" is absent.` : 'The local script target is unconfirmed.',
    ...(edit ? { edit } : {}),
  };
}
