import path from 'node:path';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { evidence, lineAt, object, scopedPath } from './facts.js';
import type { Files, Source, Scope, Subject } from './facts.js';

type Reference = { locator: string; offset: number; command: string; relative?: string; knownCwd: boolean };
const example = /^(examples?|samples?|illustrations?|示例|例子|举例)(?:\b|[：:]|$)/i;
const workflow = /releas|workflow|verification|checklist|verify|build|install|发布|验收|验证|步骤|构建|安装/i;
const directive = /^(?:\s*(?:\d+\.\s+|[-*]\s+)?)?(?:run|execute|verify|test|检查|执行|验证|运行)\b|^\s*\d+\.\s+|^\s*[-*]\s+\S/i;

export function scanDocument(file: Source): { commands: Reference[]; links: { target: string; offset: number; locator: string }[] } {
  const value = file.text ?? '';
  const tree = fromMarkdown(value);
  const commands: Reference[] = [], links: { target: string; offset: number; locator: string }[] = [];
  let skip = false, exampleNext = false, heading = '', knownCwd = true;
  const positions = new Map<string, number>();
  const locator = (kind: string) => {
    const key = heading + '/' + kind;
    const i = (positions.get(key) ?? 0) + 1;
    positions.set(key, i);
    return key + '/' + i;
  };
  const add = (line: string, start: number) => {
    const command = line.trim().replace(/^\$\s*/, '');
    if (/^(?:cd|pushd)\b/.test(command)) { knownCwd = false; }
    if (/^(?:npm|pnpm)\b.*\brun\b|^(?:(?:bash|sh|node|python3?|pwsh)\s+)?(?:\.\/|[\w.-]+\/)[^\s]+|^(?:bash|sh|node|python3?|pwsh)\s+\$/.test(command)) {
      commands.push({ command, offset: start + line.indexOf(command), locator: locator('command'), knownCwd });
    }
  };
  for (const node of tree.children) {
    const pos = node.position;
    if (!pos) continue;
    const start = pos.start.offset ?? 0, raw = value.slice(start, pos.end.offset);
    if (node.type === 'heading') { heading = raw.replace(/^#+\s*/, '').trim().toLowerCase().slice(0, 100); skip = example.test(heading); }
    if (skip || node.type === 'heading' || node.type === 'blockquote') continue;
    if (node.type === 'code') {
      if (!exampleNext && (!heading || workflow.test(heading)) && /^(?:sh|bash|shell|zsh|console|powershell|ps1)$/.test(node.lang ?? '') &&
          !/\b(?:example|sample)\b/i.test(node.meta ?? '')) {
        let offset = value.indexOf('\n', start) + 1;
        for (const line of node.value.split('\n')) { add(line, offset); offset += line.length + 1; }
      }
      exampleNext = false;
      continue;
    }
    exampleNext = /(?:for example|example|sample|示例|例如|比如)[：:]?\s*$/i.test(raw);
    if (exampleNext) continue;
    let offset = start;
    for (const line of raw.split('\n')) {
      if (directive.test(line) || workflow.test(heading)) {
        for (const match of line.matchAll(/`([^`\n]+)`/g)) add(match[1]!, offset + match.index! + 1);
        for (const match of line.matchAll(/\[[^\]]+\]\(([^)\s]+)\)/g)) {
          links.push({ target: match[1]!, offset: offset + match.index!, locator: locator('link') });
        }
      }
      offset += line.length + 1;
    }
  }
  return { commands, links };
}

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
  const pkg = /^((?:npm|pnpm)\s+run\s+)([a-zA-Z0-9_.:-]+)(?:\s|$)/.exec(statement);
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
