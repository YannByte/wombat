import type {Layout} from './workspace-target.js';
import {isSafeFile} from './material-path.js';

// A component describes a role in the Harness. Several roles may share a file.
export type Component='system-prompt'|'guardrails'|'memory'|'tool-guidance'|'subagent'|'skill'|'script'|'hook';
export type ComponentFile={
  components:readonly Component[];
  // 'resource' only makes a file available in an isolated tree. It is not load evidence.
  trial:'native'|'resource'|'session'|'unsupported';
  validate?:(text:string)=>boolean;
};

const standing:readonly Component[]=['system-prompt','guardrails','memory','tool-guidance'];
const script=/^scripts\/[a-zA-Z0-9_-]+\.(?:py|sh|js|ts|mjs|cjs)$/;
export function componentFile(layout:Layout,name:string):ComponentFile|undefined {
  const native=layout.component?.(name);
  // Agent providers opt in to exact private paths, never an entire settings directory.
  if (!isSafeFile(name,layout.skillDirectories,native?new Set([name]):undefined)) return;
  if (native) return native;
  if (name===layout.instructionTarget || layout.instructionAliases?.includes(name))
    return {components:standing,trial:'native'};
  const helper:ComponentFile={components:['script'],trial:'resource',validate:name.endsWith('.py')?layout.pythonSyntax:undefined};
  if (script.test(name)) return helper;
  for (const root of layout.skillDirectories) {
    if (!name.startsWith(root+'/')) continue;
    const rest=name.slice(root.length+1);
    const match=/^([a-z0-9]+(?:-[a-z0-9]+)*)\/(.+)$/.exec(rest);
    if (!match) continue;
    if (match[2]==='SKILL.md') return {components:['skill'],trial:'native'};
    if (script.test(match[2])) return helper;
    if (/^(?:references|assets)\/(?:[\w-]+\/)*[\w-]+\.(?:md|txt|csv|json)$/.test(match[2]))
      return {components:['skill'],trial:'resource'};
  }
}
