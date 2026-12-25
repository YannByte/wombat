import { fromMarkdown } from 'mdast-util-from-markdown';
import type { Source } from './workspace-inventory.js';

export type Reference = { locator: string; offset: number; command: string; relative?: string; fromProject?: boolean; knownCwd: boolean };
const example = /^(examples?|samples?|illustrations?|示例|例子|举例)(?:\b|[：:]|$)/i;
const workflow = /releas|workflow|verification|checklist|verify|build|install|commands?|发布|验收|验证|步骤|构建|安装|命令|执行/i;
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
const declaresOutput = /(?:\b(?:create|generate|write|deliver|save as|output)\b|新建|创建|生成|写入|交付|输出|另存为)\s*[:：]?\s*$/i;
const afterSave = /(?:\bafter (?:saving|writing|creating)\b|(?:保存|写入|创建)(?:完成)?后)[^。！？.!?;；\n]*$/i;
const conditional = /\b(?:if|when|optional|may|generated)\b|如果|若|可选|按需|生成后/i;
const toolCommand = /^(?:(?:corepack\s+pnpm|npm|pnpm)\s+run\b|(?:g?make|bash|sh|node|python3?|pwsh)\s+\S)/;

type Directory = Pick<Reference,'relative'|'knownCwd'|'fromProject'>;
const initial: Directory = { knownCwd: true };
const uncertain: Directory = { knownCwd: false };
const literalDirectory = /^(?!-)[\p{L}\p{N}._/-]+$/u;

// A prose declaration names a project directory. Shell changes are relative
// to the current command block and never carry over into another block.
function declaration(text: string): Directory | undefined {
  const plain = text.replace(/`|\*\*/g,'');
  const match = /(?:工作目录|执行目录|\b(?:cwd|working directory))\s*[:：=]\s*([^\s,，。;；]+)/i.exec(plain)
    ?? /(?:从|在|进入|切换到)\s*([^\s，。；]+?)\s*(?:目录(?:下|中|内)?|下)\s*(?:执行|运行)/.exec(plain)
    ?? /(?:从|在)\s*`([^`]+)`\s*(?:执行|运行)/.exec(text)
    ?? /\b(?:run|execute)(?: (?:the |these |all |following )*commands?)? (?:from|in)\s+(?:the\s+)?([^\s,;:]+)/i.exec(plain)
    ?? /^\s*(?:from|in)\s+([^\s,;:]+)[, ]+\s*(?:run|execute)\b/i.exec(plain);
  if (!match) return;
  const relative = match[1].replace(/(?<=[\w/])[.:：]$/, '');
  if (/^(?:根|仓库根|项目根|项目根目录|仓库根目录)$/.test(relative) || /\b(?:project|repository) root\b/i.test(plain))
    return {knownCwd:true,relative:'.',fromProject:true};
  if (/^(?:本地|当前|当前工作|this|current|your|a)$/i.test(relative)) return uncertain;
  if (!literalDirectory.test(relative) || /(?:\bor\b|或者?|如果|\bif\b)/i.test(plain)) return uncertain;
  return { knownCwd: true, relative, fromProject: true };
}

export function scanDocument(file: Partial<Source>): { commands: Reference[]; links: Link[] } {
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
  const outputs = new Set<string>();
  const positions = new Map<string, number>();
  const locator = (kind: string) => {
    const key = heading + '/' + kind;
    const i = (positions.get(key) ?? 0) + 1;
    positions.set(key, i);
    return key + '/' + i;
  };
  let context = initial;
  const addCommand = (line: string, start: number, directory: Directory, explicit: boolean) => {
    let command = line.trim().replace(/^\$\s*/, '');
    let offset = start + line.indexOf(command);
    while (/^(?:cd|pushd|popd)\b/.test(command)) {
      const split = command.indexOf('&&');
      const change = (split < 0 ? command : command.slice(0,split)).trim();
      const dir = /^cd\s+(?:--\s+)?(?:'([^']+)'|"([^"]+)"|(\S+))$/.exec(change)?.slice(1).find(Boolean);
      if (!directory.knownCwd || !dir || !literalDirectory.test(dir) || dir.startsWith('/')) directory = uncertain;
      else directory = { ...directory, relative: directory.relative ? directory.relative + '/' + dir : dir };
      if (split < 0) return directory;
      const rest = command.slice(split+2).trimStart();
      offset += command.length - rest.length;
      command = rest;
    }
    if (toolCommand.test(command) || (explicit && /^(?:\.{1,2}\/|[^\s]+\/)[^\s]+/.test(command))) {
      commands.push({ command, offset, locator: locator('command'), ...directory });
    }
    return directory;
  };
  const addLink = (target: string, offset: number, context: string) => {
    if (!target || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(target)) return;
    links.push({ target, offset, locator: locator('link'), conditional: conditional.test(context) || (outputs.has(target) && afterSave.test(context)),
      dependency: dependency.test(context) });
  };
  // Markdown may fold an unindented declaration into the preceding list
  // item. Process each paragraph in source order, including lazy continuations.
  const visit = (node: MarkdownNode, paragraphStart = 0, advance?: (until:number)=>void) => {
    const start = node.position?.start.offset ?? paragraphStart;
    if (node.type === 'blockquote') return;
    if (node.type === 'paragraph') {
      let cursor = start;
      const end = node.position?.end.offset ?? start;
      const lines = value.slice(start,end).split('\n');
      let index = 0;
      const consume = (until:number) => {
        if (exampleNext) return;
        while (index < lines.length && cursor + lines[index].length <= until) {
          const line = lines[index++];
          context = declaration(line) ?? context;
          cursor += line.length + 1;
        }
      };
      node.children?.forEach(child => visit(child,start,consume));
      consume(end);
      return;
    }
    advance?.(start);
    const before = value.slice(Math.max(paragraphStart, value.lastIndexOf('\n', start - 1) + 1), start);
    if (node.type === 'link' || node.type === 'linkReference') {
      addLink(node.url ?? definitions.get(node.identifier ?? '') ?? '', start, before);
      return;
    }
    if (node.type === 'inlineCode' && node.value) {
      // Only a prior declaration of this exact output can qualify its post-save read.
      if (declaresOutput.test(before)) outputs.add(node.value);
      if (reading.test(before) && /^[^\s]+\.[a-z0-9]{1,8}(?:#[^\s]+)?$/i.test(node.value)) addLink(node.value, start, before);
      else if (!reading.test(before)) addCommand(node.value, start + 1, /\b(?:cd|pushd)\b/i.test(before) ? uncertain : declaration(before) ?? context, executed.test(before));
      return;
    }
    node.children?.forEach(child => visit(child, paragraphStart, advance));
  };
  for (const node of tree.children) {
    const start = node.position?.start.offset ?? 0;
    const raw = value.slice(start, node.position?.end.offset);
    if (node.type === 'heading') {
      heading = raw.replace(/^#+\s*/, '').trim().toLowerCase().slice(0, 100);
      skip = example.test(heading);
      context = initial;
      exampleNext = false;
      continue;
    }
    if (skip || node.type === 'blockquote') continue;
    if (node.type === 'code') {
      if (!exampleNext && (!heading || workflow.test(heading)) && shell.test(node.lang ?? '') &&
          !/\b(?:example|sample)\b/i.test(node.meta ?? '')) {
        let offset = value.indexOf('\n', start) + 1;
        let directory = context;
        for (const line of node.value.split('\n')) {
          directory = addCommand(line, offset, directory, true);
          const next=value.indexOf('\n',offset);
          offset=next<0?value.length:next+1;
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

// Use the original offsets for host import syntax. Preserve whitespace and
// line numbers while excluding code examples and raw HTML.
export function proseLines(content:string) {
  const fragments:string[]=[];
  let offset=0;
  function visit(node:MarkdownNode){
    const start=node.position?.start.offset,end=node.position?.end.offset;
    if(start!==undefined&&end!==undefined&&['code','inlineCode','html'].includes(node.type)){
      fragments.push(content.slice(offset,start),content.slice(start,end).replace(/[^\r\n]/g,' '));
      offset=end;
    }else node.children?.forEach(visit);
  }
  visit(fromMarkdown(content));
  return (fragments.join('')+content.slice(offset)).split('\n');
}
