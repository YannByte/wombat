import path from 'node:path';
import { definition, evidence, scopedPath } from '../../infra/workspace-inventory.js';
import type { Files, Scope, Source, Subject } from '../../infra/workspace-inventory.js';
import type { StaticHostProfile } from '../ports.js';

export const claudeStatic = {
  skillDirectories: ['.claude/skills'],
  instructionFiles: ['CLAUDE.md', '.claude/CLAUDE.md', 'CLAUDE.local.md'],
  supportedVersion: /^2\.1\.\d+(?:[-+].+)?$/,
  configuration: {
    files: ['.claude/settings.json', '.claude/settings.local.json'],
    fields: { hooks: 'object', permissions: 'object', disableAllHooks: 'boolean', allowManagedPermissionRulesOnly: 'boolean',
      env: 'object', model: 'string', enabledPlugins: 'object', allowManagedHooksOnly: 'boolean' },
    hookEvents: new Set('PreToolUse PostToolUse PostToolUseFailure PermissionRequest UserPromptSubmit Notification Stop StopFailure SubagentStart SubagentStop SessionStart SessionEnd PreCompact PostCompact ConfigChange InstructionsLoaded TaskCompleted TeammateIdle WorktreeCreate WorktreeRemove Setup Elicitation ElicitationResult FileChanged CwdChanged'.split(' ')),
    extraHook: 'http',
  },
} satisfies StaticHostProfile;

export function nativeImports(files: Files, scope: Scope, roots: Source[]): { subjects: Subject[]; sources: Source[] } {
  const subjects: Subject[] = [], sources = [...roots], visited = new Set<string>();
  const scan = (file: Source, stack: string[]) => {
    if (visited.has(file.source) || file.text === undefined) return;
    visited.add(file.source);
    let code = false, index = 0, line = 0;
    for (const text of file.text.split('\n')) {
      line++;
      if (/^\s*(?:```|~~~)/.test(text)) { code = !code; continue; }
      if (code) continue;
      const candidate = text.replace(/`[^`]*`/g, '');
      for (const match of candidate.matchAll(/(?:^|\s)@([^\s,;)]+)/g)) {
        const name = match[1]!;
        if (!/[./$~]/.test(name)) continue;
        const target = /^[\w./-]+$/.test(name) ? scopedPath(scope.project, path.dirname(file.source), name) : undefined;
        const next = target ? files.file(target) : undefined;
        const cycle = target && [...stack, file.source].includes(target);
        const atLimit = stack.length >= 4;
        const state = cycle ? 'invalid' : atLimit || !next ? 'unknown' : next.state;
        const item = definition('instruction.import', file, state, cycle ? 'The native import chain contains a cycle.' :
          state === 'missing' ? 'The native import target is absent.' : state === 'present' ? 'The native import target is readable.' :
          'The native import requires more scope, approval, or evidence.', String(++index), line);
        if (next) item.evidence.push(evidence(next));
        subjects.push(item);
        if (next && state === 'present' && /\.md$/i.test(next.source) && !visited.has(next.source)) { sources.push(next); scan(next, [...stack, file.source]); }
      }
    }
  };
  roots.forEach(root => scan(root, []));
  return { subjects, sources };
}
