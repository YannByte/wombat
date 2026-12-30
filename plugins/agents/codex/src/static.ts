import {directorySkills} from '@wombat/workspace';
import {
  skillTarget,
  type Files,
  type Scope, type SkillDiscoveryResult,
  type StaticAgentAdapter,
} from '@wombat/workspace';

const CODEX_SKILL_DIRS = ['.agents/skills'] as const;
export const CODEX_HOOK_EVENTS = new Set(
  'SessionStart SessionEnd UserPromptSubmit PreToolUse PostToolUse PermissionRequest PreCompact PostCompact SubagentStart SubagentStop Stop Interrupt'.split(' '),
);
function discoverCodexSkills(files: Files, scope: Scope): SkillDiscoveryResult {
  return directorySkills(files,scope,CODEX_SKILL_DIRS[0],(fm,name)=>{
      const metadata = fm && fm.present && fm.valid ? fm.data : undefined;
      const skillName = metadata?.name;
      const description = metadata?.description;
      return Boolean(
        metadata &&
        typeof description === 'string' &&
        description.trim() &&
        description.length <= 1024 &&
        typeof skillName === 'string' &&
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skillName) &&
        skillName.length <= 64 &&
        skillName === name,
      );
  });
}

export const codexStaticAdapter: StaticAgentAdapter = {
  instructionTarget: 'AGENTS.md',
  skillDirectories: CODEX_SKILL_DIRS,
  surface: 'codex.workspace@3',
  supportsOverlay: true,
  matchesLayout(target) {
    return target === 'AGENTS.md' || (skillTarget.test(target) && CODEX_SKILL_DIRS.some(root => target.startsWith(root + '/')));
  },
  skillConflict(_target, others) {
    return others.size > 0;
  },
  personalTarget(filePath) {
    if (/^\.codex\/(?:AGENTS(?:\.override)?\.md|skills\/[a-z0-9-]{1,64}\/SKILL\.md)$/.test(filePath)) {
      return filePath.slice('.codex/'.length);
    }
    return undefined;
  },
  skills: discoverCodexSkills,
};
