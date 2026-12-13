import {dshSource} from './source.js';
import path from 'node:path';
import {defineComponent} from 'cordis';
import type {AgentCapabilities} from '../surface.js';
import {dshStatic,declaresDsh,dshBundle} from './static.js';

const dsh={
  id:'dsh',source:dshSource,
  surface:{
    ...dshStatic,instructionTarget:'AGENTS.md',projectRoots:true,bundle:dshBundle,
    matches(files,project,version) {
      return declaresDsh(files.json(files.file(path.join(project,'package.json')))) ||
        files.reference(path.join(project,'.dsh')).directory || Boolean(version);
    },
    conflict:(target,others)=>target.startsWith('.agents/') && [...others].some(file=>file.startsWith('.dsh/skills/')),
    hookTarget:(command,scope,event)=>({command,knownCwd:event==='SessionStart',cwd:scope.cwd}),
  },
} satisfies AgentCapabilities;
export const dshPlugin=defineComponent({
  name:'agent.dsh',revision:4,product:dsh.id,layout:{instructionTarget:dsh.surface.instructionTarget,skillDirectories:dsh.surface.skillDirectories},canExecute:false,
  apply(ctx){ctx.provide('agent.dsh',dsh);},
});
