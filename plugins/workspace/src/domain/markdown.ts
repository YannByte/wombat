import { fromMarkdown } from 'mdast-util-from-markdown';
import type { Source } from './workspace-inventory.js';

export type Reference = { locator: string; offset: number; command: string; relative?: string; knownCwd: boolean };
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
const declaresOutput = /(?:\b(?:create|generate|write|deliver|save as|output)\b|新建|创建|生成|写入|交付|输出|另存为)\s*[:：]?\s*$/i;
const afterSave = /(?:\bafter (?:saving|writing|creating)\b|(?:保存|写入|创建)(?:完成)?后)[^。！？.!?;；\n]*$/i;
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
  const outputs = new Set<string>();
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
    links.push({ target, offset, locator: locator('link'), conditional: conditional.test(context) || (outputs.has(target) && afterSave.test(context)),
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
      // Only a prior declaration of this exact output can qualify its post-save read.
      if (declaresOutput.test(before)) outputs.add(node.value);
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
