import path from 'node:path';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { evidence, lineAt, object, scopedPath } from './facts.js';
import { makeTarget } from './make.js';
import type { Files, Source, Scope, Subject } from './facts.js';

type Reference = { locator: string; offset: number; command: string; relative?: string; knownCwd: boolean };
const example = /^(examples?|samples?|illustrations?|示例|例子|举例)(?:\b|[：:]|$)/i;
const workflow = /releas|workflow|verification|checklist|verify|build|install|发布|验收|验证|步骤|构建|安装/i;
type MarkdownNode = {
  type: string;
  position?: { start: { offset?: number }; end: { offset?: number } };
  children?: MarkdownNode[];
  value?: string;
  url?: string;
  identifier?: string;
};
type Link = { target: string; offset: number; locator: string; conditional: boolean; dependency: boolean };

const shell = /^(?:sh|bash|shell|zsh|console|powershell|ps1)$/;
const executed = /(?:\b(?:run|execute|invoke)\b|运行|执行|调用)\s*[:：]?\s*$/i;
const reading = /(?:\b(?:read|see|open|consult)\b|读取|阅读|参阅|参见|参考|打开)\s*[:：]?\s*$/i;
const dependency = /(?:\b(?:read|use|follow|consult|open|load)\b|读取|阅读|使用|查阅|打开|加载|按|遵循)\s*[:：]?\s*$/i;
const conditional = /\b(?:if|when|optional|may|generated)\b|如果|若|可选|按需|生成后/i;
const toolCommand = /^(?:(?:corepack\s+pnpm|npm|pnpm)\s+run\b|(?:g?make|bash|sh|node|python3?|pwsh)\s+\S)/;

export function scanDocument(file: Source): { commands: Reference[]; links: Link[] } {
  const value = file.text ?? '';
  const content = value.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, block => block.replace(/[^\r\n]/g, ' '));
  const tree = fromMarkdown(content);
  const definitions = new Map<string, string>();
  const collectDefinitions = (node: MarkdownNode) => {
    if (node.type === 'definition' && node.identifier && node.url && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node.url);
    }
    node.children?.forEach(collectDefinitions);
  };
  collectDefinitions(tree);

  const commands: Reference[] = [], links: Link[] = [];
  let skip = false, exampleNext = false, heading = '';
  const positions = new Map<string, number>();
  const locator = (kind: string) => {
    const key = heading + '/' + kind;
    const i = (positions.get(key) ?? 0) + 1;
    positions.set(key, i);
    return key + '/' + i;
  };
  const addCommand = (line: string, start: number, knownCwd: boolean, explicit: boolean) => {
    const command = line.trim().replace(/^\$\s*/, '');
    if (toolCommand.test(command) || (explicit && /^(?:\.{1,2}\/|[^\s]+\/)[^\s]+/.test(command))) {
      commands.push({ command, offset: start + line.indexOf(command), locator: locator('command'), knownCwd });
    }
  };
  const addLink = (target: string, offset: number, context: string) => {
    if (!target || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(target)) return;
    links.push({ target, offset, locator: locator('link'), conditional: conditional.test(context),
      dependency: dependency.test(context) });
  };
  const visit = (node: MarkdownNode, paragraphStart = 0) => {
    const start = node.position?.start.offset ?? paragraphStart;
    if (node.type === 'blockquote') return;
    if (node.type === 'paragraph') paragraphStart = start;
    const before = value.slice(Math.max(paragraphStart, value.lastIndexOf('\n', start - 1) + 1), start);
    if (node.type === 'link' || node.type === 'linkReference') {
      addLink(node.url ?? definitions.get(node.identifier ?? '') ?? '', start, before);
      return;
    }
    if (node.type === 'inlineCode' && node.value) {
      if (reading.test(before) && /^[^\s]+\.[a-z0-9]{1,8}(?:#[^\s]+)?$/i.test(node.value)) addLink(node.value, start, before);
      else if (!reading.test(before)) addCommand(node.value, start + 1, !/\b(?:cd|pushd)\b/i.test(before), executed.test(before));
      return;
    }
    node.children?.forEach(child => visit(child, paragraphStart));
  };
  for (const node of tree.children) {
    const start = node.position?.start.offset ?? 0;
    const raw = value.slice(start, node.position?.end.offset);
    if (node.type === 'heading') {
      heading = raw.replace(/^#+\s*/, '').trim().toLowerCase().slice(0, 100);
      skip = example.test(heading);
      exampleNext = false;
      continue;
    }
    if (skip || node.type === 'blockquote') continue;
    if (node.type === 'code') {
      if (!exampleNext && (!heading || workflow.test(heading)) && shell.test(node.lang ?? '') &&
          !/\b(?:example|sample)\b/i.test(node.meta ?? '')) {
        let offset = value.indexOf('\n', start) + 1;
        let knownCwd = true;
        for (const line of node.value.split('\n')) {
          if (/^\s*(?:\$\s*)?(?:cd|pushd|popd)\b/.test(line)) knownCwd = false;
          addCommand(line, offset, knownCwd, true);
          offset += line.length + 1;
        }
      }
      exampleNext = false;
      continue;
    }
    exampleNext = /(?:for example|example|sample|示例|例如|比如)[：:]?\s*$/i.test(raw);
    visit(node, start);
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
