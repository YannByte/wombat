import { documentPath, evidence, nativeFact, type Source } from './workspace-inventory.js';
import type { ImportResolver, ImportFact } from '../ports/agent.js';
import { proseLines } from './markdown.js';

export function instructionImports(label: string, links = false): ImportResolver {
  return (files, project, roots) => {
    const facts: ImportFact[] = [];
    const sources = [...roots];
    const visited = new Set<string>();
    const scan = (file: Source, stack: string[]) => {
      if (visited.has(file.source) || file.text === undefined) return;
      visited.add(file.source);
      let index = 0;
      for (const [i, candidate] of proseLines(file.text).entries()) {
        const line = i + 1;
        const targets: string[] = [];
        const plain = links
          ? candidate.replace(/@\[[^\]]*\]\(([^)\s]+)\)/g, (_, target: string) => {
              targets.push(target);
              return ' ';
            })
          : candidate;
        for (const match of plain.matchAll(/(?:^|\s)@([^\s,;)]+)/g)) {
          if (/[./$~]/.test(match[1])) targets.push(match[1]);
        }
        for (const name of targets) {
          const target = /^[\w./-]+$/.test(name) ? documentPath(project, file, name) : undefined;
          const next = target ? files.file(target) : undefined;
          const cycle = target && [...stack, file.source].includes(target);
          const atLimit = stack.length >= 4;
          const state = cycle ? 'invalid' : atLimit || !next ? 'unknown' : next.state;
          const item = nativeFact(
            file,
            state,
            cycle
              ? 'The ' + label + ' chain contains a cycle.'
              : state === 'missing'
                ? 'The ' + label + ' target is absent.'
                : state === 'present'
                  ? 'The ' + label + ' target is readable.'
                  : 'The ' + label + ' requires more scope, approval, or evidence.',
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
    roots.forEach((root) => scan(root, []));
    return { facts, sources };
  };
}
