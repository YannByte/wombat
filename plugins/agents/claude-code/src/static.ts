import {directorySkills} from '@wombat/workspace';
import {instructionImports} from '@wombat/workspace';
import {
  skillTarget,
  type Files,
  type Scope,
  type SkillDiscoveryResult, type StaticAgentAdapter,
} from '@wombat/workspace';

const CLAUDE_SKILL_DIRS = ['.claude/skills'] as const;
export const nativeImports=instructionImports('native import');
function discoverClaudeSkills(files: Files, scope: Scope): SkillDiscoveryResult {
  return directorySkills(files,scope,CLAUDE_SKILL_DIRS[0],(fm)=>{
      const metadata = fm ? (!fm.present ? {} : fm.valid ? fm.data : undefined) : undefined;
      const skillName = metadata?.name;
      const description = metadata?.description;
      return Boolean(
        metadata &&
        (description === undefined || (typeof description === 'string' && description.trim() && description.length <= 1024)) &&
        (skillName === undefined || (typeof skillName === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skillName) && skillName.length <= 64)),
      );
  });
}

export const claudeStaticAdapter: StaticAgentAdapter = {
  instructionTarget: 'CLAUDE.md',
  skillDirectories: CLAUDE_SKILL_DIRS,
  surface: 'claude-code.workspace@3',
  supportsOverlay: false,
  matchesLayout(target) {
    return target === 'CLAUDE.md' || (skillTarget.test(target) && CLAUDE_SKILL_DIRS.some(root => target.startsWith(root + '/')));
  },
  skillConflict(_target, others) {
    return others.size > 0;
  },
  skills: discoverClaudeSkills,
};
