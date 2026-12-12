import path from 'node:path';
import { evidence } from '../../infra/workspace-inventory.js';
import type { Files, Subject } from '../../infra/workspace-inventory.js';

export function makeTarget(files: Files, subject: Pick<Subject, 'rule' | 'identity' | 'evidence'>,
  base: string, statement: string, generated: ReadonlySet<string>, ambiguousCwd: boolean): Subject {
  const unknown = (message: string): Subject => ({ ...subject, state: 'unknown', message });
  const name = /^(?:g?make)\s+([a-zA-Z0-9_.-]+)$/.exec(statement)?.[1];
  if (!name || name.startsWith('-')) return unknown('Only a single literal Make target with no options can be checked.');
  for (const filename of ['GNUmakefile', 'makefile', 'Makefile']) {
    const source = files.file(path.join(base, filename));
    if (source.state === 'missing') continue;
    subject.evidence.push(evidence(source));
    if (source.text === undefined) return unknown('The Makefile could not be read.');
    let dynamic = false;
    let depth = 0;
    for (const raw of source.text.replace(/\\\r?\n/g, ' ').split(/\r?\n/)) {
      if (raw.startsWith('\t')) continue;
      const line = raw.split('#', 1)[0]!.trim();
      if (!line) continue;
      if (/^(?:ifeq|ifneq|ifdef|ifndef)(?:\s|\()/.test(line)) { depth++; continue; }
      if (/^endif\b/.test(line)) { depth--; continue; }
      if (/^(?:-?include|sinclude|define|override\s+define|\.RECIPEPREFIX)\b/.test(line) || /\$\(\s*eval\b/.test(line)) dynamic = true;
      const rule = /^([^:]+)::?(?![:=])\s*(.*)$/.exec(line);
      if (!rule || rule[1]!.includes('=') || /^\S+\s*(?:[?:+!]?=)/.test(rule[2]!)) {
        if (/^\$[({]/.test(line)) dynamic = true;
        continue;
      }
      const targets = rule[1]!.trim().split(/\s+/);
      if (targets.some(target => /[%$*?]/.test(target) || target === '.DEFAULT')) dynamic = true;
      if (targets.includes(name)) {
        if (depth === 0) return { ...subject, state: 'present', message: 'The Make target is declared.' };
        dynamic = true;
      }
    }
    if (dynamic || generated.has(name)) return unknown('The Make target may depend on includes, patterns, generated targets or conditional rules.');
    if (ambiguousCwd) return unknown('The Make target is absent from the selected working directory. The command working directory is unconfirmed.');
    return { ...subject, state: 'missing', message: `Make target "${name}" is absent from the Makefile.` };
  }
  return unknown('No Makefile was found in the selected working directory.');
}
