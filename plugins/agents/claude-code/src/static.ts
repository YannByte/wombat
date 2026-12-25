import {directorySkills,groupedHookConfiguration} from '@wombat/workspace';
import path from 'node:path';
import {observedTask,instructionImports} from '@wombat/workspace';
import {
  ancestors, object, skillTarget,
  type Files, type Hook,
  type InstructionDiscovery, type Scope,
  type SkillDiscoveryResult, type SkillRoot, type Source, type StaticAgentAdapter,
} from '@wombat/workspace';
import { parseJsonStrict } from '@wombat/agent-support';

const CLAUDE_SKILL_DIRS = ['.claude/skills'] as const;
const CLAUDE_INSTRUCTION_FILES = ['CLAUDE.md', '.claude/CLAUDE.md', 'CLAUDE.local.md'] as const;
// Project settings are loaded before local settings; settings.local.json takes precedence over settings.json.
const CLAUDE_CONFIG_FILES = ['.claude/settings.json', '.claude/settings.local.json'] as const;
const CLAUDE_FIELDS: Readonly<Record<string, 'string' | 'number' | 'object' | 'array' | 'boolean'>> = {
  hooks: 'object',
  permissions: 'object',
  disableAllHooks: 'boolean',
  allowManagedPermissionRulesOnly: 'boolean',
  env: 'object',
  model: 'string',
  enabledPlugins: 'object',
  allowManagedHooksOnly: 'boolean',
};
const CLAUDE_HOOK_EVENTS = new Set(
  'PreToolUse PostToolUse PostToolUseFailure PermissionRequest UserPromptSubmit Notification Stop StopFailure SubagentStart SubagentStop SessionStart SessionEnd PreCompact PostCompact ConfigChange InstructionsLoaded TaskCompleted TeammateIdle WorktreeCreate WorktreeRemove Setup Elicitation ElicitationResult FileChanged CwdChanged'.split(' '),
);

function claudeHookTarget(command: string, scope: Scope, event: string): Hook['target'] {
  const match = /^(?<prefix>(?:bash |sh |node |python3 )?)"?\$(?:\{CLAUDE_PROJECT_DIR\}|CLAUDE_PROJECT_DIR)\//.exec(command);
  if (!match) return { command, knownCwd: event === 'SessionStart', cwd: scope.cwd };
  return {
    command: (match.groups?.prefix ?? '') + './' + command.slice(match[0].length).replace(/"(?=\s|$)/, ''),
    knownCwd: true,
    cwd: scope.project,
  };
}

export const nativeImports=instructionImports('native import');

function parseClaudeConfiguration(files:Files,scope:Scope){
  return groupedHookConfiguration(files,scope,{
    names:CLAUDE_CONFIG_FILES,fields:CLAUDE_FIELDS,events:CLAUDE_HOOK_EVENTS,
    parse:(_,text)=>parseJsonStrict(text),
    note:(name,count)=>name.endsWith('settings.local.json')&&count>1?' Local settings take precedence over project settings.':'',
    target:claudeHookTarget,
    otherHook:row=>row.type==='http'&&typeof row.url==='string',
  });
}

function discoverClaudeInstructions(files: Files, scope: Scope): InstructionDiscovery {
  const instructions: Source[] = [];
  const observed: Source[] = [];
  for (const directory of ancestors(scope.project, scope.cwd)) {
    for (const name of CLAUDE_INSTRUCTION_FILES) {
      const file = files.file(path.join(directory, name));
      observed.push(file);
      if (file.text?.trim()) instructions.push(file);
    }
  }
  return {
    instructions,
    observed,
    equivalent: new Map(),
    truncated: new Set(),
    shadowedBy: new Map(),
    uncertain: false,
    dependencies: [],
  };
}

function discoverClaudeSkills(files: Files, scope: Scope, sourceRoots: string[]): SkillDiscoveryResult {
  return directorySkills(files,scope,sourceRoots,CLAUDE_SKILL_DIRS[0],(fm)=>{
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
  imports: nativeImports,
  configuration: parseClaudeConfiguration,
  instructions: discoverClaudeInstructions,
  skills: discoverClaudeSkills,
  observe: observedTask({
    configured:value=>Object.hasOwn(value,'permissions')||Object.hasOwn(value,'allowManagedPermissionRulesOnly'),
    hook:'Selected version-bound hook observation.',
    observation:'Selected policy observation.',
    staticNote:'Static configuration only.',
  }),
};
