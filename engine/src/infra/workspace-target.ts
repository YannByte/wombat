import type { Host } from './workspace-inventory.js';

export const skillTarget = /^\.(agents|claude|dsh)\/skills\/[a-z0-9]+(?:-[a-z0-9]+)*\/SKILL\.md$/;
export const workspaceTarget = (path:string) => path==='AGENTS.md'||path==='CLAUDE.md'||skillTarget.test(path);

export function matchesLayout(host:Host,target:string) {
  const root=skillTarget.exec(target)?.[1];
  switch (host) {
    case 'codex': return target==='AGENTS.md'||root==='agents';
    case 'claude-code': return target==='CLAUDE.md'||root==='claude';
    case 'dsh': return root==='dsh'||root==='agents'||target==='AGENTS.md';
  }
}
