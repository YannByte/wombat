import {codexSource} from './source.js';
import {defineComponent} from 'cordis';
import type {HostCapabilities} from '../surface.js';
import {codexStatic} from './static.js';
import {codexSessions} from './session.js';
import {codexSkills} from './skill-probe.js';

const codex={
  id:'codex',source:codexSource,sessions:codexSessions,skill:codexSkills,
  surface:{
    ...codexStatic,instructionTarget:'AGENTS.md',firstInstruction:true,requireFolderName:true,observations:true,
    hookTarget:(command,scope)=>({command,knownCwd:true,cwd:scope.cwd}),
    personalTarget(path) {
      if (/^\.codex\/(?:AGENTS(?:\.override)?\.md|skills\/[a-z0-9-]{1,64}\/SKILL\.md)$/.test(path))
        return path.slice('.codex/'.length);
    },
  },
} satisfies HostCapabilities;
export const codexPlugin=defineComponent({
  name:'host.codex',revision:7,product:codex.id,layout:{instructionTarget:codex.surface.instructionTarget,skillDirectories:codex.surface.skillDirectories},canExecute:!!codex.sessions,
  apply(ctx){ctx.provide('host.codex',codex);},
});
