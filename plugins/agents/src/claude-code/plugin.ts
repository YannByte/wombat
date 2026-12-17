import {claudeSource} from './source.js';
import {defineComponent} from 'cordis';
import type {AgentCapabilities} from '../surface.js';
import {claudeStatic,nativeImports} from './static.js';

const claude={
  id:'claude-code',source:claudeSource,
  surface:{
    ...claudeStatic,instructionTarget:'CLAUDE.md',imports:nativeImports,observations:true,
    hookTarget(command,scope,event) {
      const match=/^(?<prefix>(?:bash |sh |node |python3 )?)"?\$(?:\{CLAUDE_PROJECT_DIR\}|CLAUDE_PROJECT_DIR)\//.exec(command);
      if (!match) return {command,knownCwd:event==='SessionStart',cwd:scope.cwd};
      return {command:(match.groups?.prefix??'')+'./'+command.slice(match[0].length).replace(/"(?=\s|$)/,''),
        knownCwd:true,cwd:scope.project};
    },
  },
} satisfies AgentCapabilities;
export const claudeCodePlugin=defineComponent({
  name:'agent.claude-code',isCurrent:()=>!!process.env.CLAUDECODE,revision:7,product:claude.id,layout:{
    instructionTarget:claude.surface.instructionTarget,skillDirectories:claude.surface.skillDirectories,
    imports:{entries:claude.surface.instructionFiles,revision:1,resolve:claude.surface.imports},
  },canExecute:false,
  apply(ctx){ctx.provide('agent.claude-code',claude);},
});
