import {directorySkills,groupedHookConfiguration} from '@wombat/workspace';
import path from 'node:path';
import {observedTask} from '@wombat/workspace';
import {
  ancestors, object, skillTarget,
  type Files, type Hook, type InstructionDiscovery,
  type Scope, type SkillDiscoveryResult, type SkillRoot, type Source,
  type StaticAgentAdapter,
} from '@wombat/workspace';
import { parseJsonStrict, parseTomlSafe, utf8ByteLength } from '@wombat/agent-support';

const CODEX_SKILL_DIRS = ['.agents/skills'] as const;
const CODEX_INSTRUCTION_FILES = ['AGENTS.override.md', 'AGENTS.md'] as const;
const CODEX_DEFAULT_MAX_BYTES = 32768;
const CODEX_CONFIG_FILES = ['.codex/config.toml', '.codex/hooks.json'] as const;
const CODEX_FIELDS: Readonly<Record<string, 'string' | 'number' | 'object' | 'array' | 'boolean'>> = {
  description: 'string',
  approval_policy: 'string',
  sandbox_mode: 'string',
  project_doc_max_bytes: 'number',
  project_doc_fallback_filenames: 'array',
  hooks: 'object',
  features: 'object',
  mcp_servers: 'object',
  model: 'string',
};
export const CODEX_HOOK_EVENTS = new Set(
  'SessionStart SessionEnd UserPromptSubmit PreToolUse PostToolUse PermissionRequest PreCompact PostCompact SubagentStart SubagentStop Stop Interrupt'.split(' '),
);

// Only report a required expansion, never arbitrary CLAUDE_* names. Plugin
// hooks may have compatibility variables. No environment or shell is queried.
function projectVariable(command:string) {
  let quote='';
  for (let i=0;i<command.length;i++) {
    const ch=command[i];
    if (ch==='\\' && quote!=="'") { i++; continue; }
    if (quote && ch===quote) { quote=''; continue; }
    if (quote==="'") continue;
    if (!quote && (ch==="'" || ch==='"')) { quote=ch; continue; }
    if (!quote && ch==='#' && (!i || /\s/.test(command[i-1]))) {
      i=command.indexOf('\n',i);
      if (i<0) break;
      continue;
    }
    if (!quote && command.startsWith('CLAUDE_PROJECT_DIR=',i) && (!i || /[\s;&|]/.test(command[i-1]))) return;
    if (ch==='$' && /^\$(?:(?:env:)?CLAUDE_PROJECT_DIR\b|\{CLAUDE_PROJECT_DIR(?:\}|:?\?))/.test(command.slice(i)))
      return {name:'CLAUDE_PROJECT_DIR',provider:'Claude Code',host:'Codex'};
  }
}

function parseCodexConfiguration(files:Files,scope:Scope){
  return groupedHookConfiguration(files,scope,{
    names:CODEX_CONFIG_FILES,fields:CODEX_FIELDS,events:CODEX_HOOK_EVENTS,
    parse:(name,text)=>name.endsWith('.toml')?parseTomlSafe(text):parseJsonStrict(text),
    validField:(name,value)=>name!=='project_doc_max_bytes'||(typeof value==='number'&&Number.isSafeInteger(value)&&value>=0),
    target:(command,{cwd})=>({command,knownCwd:true,cwd}),
    otherHook:row=>row.type==='mcp_tool'&&typeof row.server==='string'&&typeof row.tool==='string',
    foreignVariable:projectVariable,
  });
}

function discoverCodexInstructions(
  files: Files,
  scope: Scope,
  config: ReturnType<typeof parseCodexConfiguration>,
): InstructionDiscovery {
  const instructions: Source[] = [];
  const effective = new Set<string>();
  const equivalent = new Map<string, string>();
  const truncated = new Set<string>();
  const shadowedBy = new Map<string, string>();
  const reasons = new Map<string, string>();
  const settings = config.records.find(record => record.source.source.endsWith('config.toml'));
  const budget = settings?.value.project_doc_max_bytes;
  const fallback = settings?.value.project_doc_fallback_filenames;
  const names: string[] = [...CODEX_INSTRUCTION_FILES];
  if (Array.isArray(fallback)) {
    names.push(...fallback.filter((name): name is string => typeof name === 'string' && /^[\w.-]+\.md$/i.test(name)));
  }

  const observed: Source[] = [];
  const limit = typeof budget === 'number' ? budget : CODEX_DEFAULT_MAX_BYTES;
  let remaining = limit;
  const omitted = new Set<string>();
  for (const directory of ancestors(scope.project, scope.cwd)) {
    const candidates = names.map(name => files.file(path.join(directory, name)));
    observed.push(...candidates);
    // An unreadable higher-priority entry may shadow lower-priority files in the same directory.
    const unknown = candidates.findIndex(file => file.state === 'unknown');
    const selected = (unknown < 0 ? candidates : candidates.slice(0, unknown)).filter(file => file.text?.trim());
    const winner = selected[0];
    if (winner) {
      const size = utf8ByteLength(winner.text ?? '');
      if (size > remaining) {
        (remaining ? truncated : omitted).add(winner.source);
        reasons.set(winner.source, 'The combined Codex instruction chain exceeds project_doc_max_bytes (' +
          limit + ' bytes). This entry is ' + (remaining ? 'truncated.' : 'omitted.'));
        remaining = 0;
      } else {
        remaining -= size;
        effective.add(winner.source);
        instructions.push(winner);
      }
      for (const item of selected.slice(1)) {
        shadowedBy.set(item.source, winner.source);
        if (item.text === winner.text && effective.has(winner.source)) {
          equivalent.set(item.source, winner.source);
        }
      }
    }
  }

  // A broken Hook file does not affect instruction precedence.
  const uncertain = settings
    ? !!settings.invalid
    : config.facts.some(item => item.evidence[0]?.source.endsWith('config.toml'));
  const dependencies = settings && (Array.isArray(fallback) || typeof budget === 'number') ? [settings.source] : [];
  return { instructions, observed, equivalent, truncated, omitted, shadowedBy, reasons, uncertain, dependencies };
}

function discoverCodexSkills(files: Files, scope: Scope, sourceRoots: string[]): SkillDiscoveryResult {
  return directorySkills(files,scope,sourceRoots,CODEX_SKILL_DIRS[0],(fm,name)=>{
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
  configuration: parseCodexConfiguration,
  instructions: discoverCodexInstructions,
  skills: discoverCodexSkills,
  observe: observedTask({
    configured:value=>Object.hasOwn(value,'permissions')||Object.hasOwn(value,'sandbox_mode'),
    hook:'Selected version-bound hook observation.',
    observation:'Selected policy observation.',
    staticNote:'Static configuration only.',
  }),
};
