import {readSessions} from '@wombat/runtime';
import {availableModels,isolatedVersion} from './isolated-session.js';
import {codexSource} from './source.js';
import {defineComponent} from 'cordis';
import type {AgentCapabilities} from '../surface.js';
import {codexStatic} from './static.js';
import {codexSessions} from './session.js';
import {codexSkills} from './skill-probe.js';

import {CoreError} from '@wombat/protocol/shared';

async function codexVersion(...args:Parameters<typeof isolatedVersion>) {
  try {return await isolatedVersion(...args);}
  catch (error) {
    if (error instanceof CoreError && error.code==='CODEX_UNAVAILABLE')
      throw new CoreError('AGENT_UNAVAILABLE','Codex is unavailable.');
    throw error;
  }
}

const codex={
  id:'codex',version:codexVersion,models:availableModels,readOnly:readSessions(codexSessions),source:codexSource,sessions:codexSessions,skill:codexSkills,
  surface:{
    ...codexStatic,instructionTarget:'AGENTS.md',firstInstruction:true,requireFolderName:true,observations:true,
    hookTarget:(command,scope)=>({command,knownCwd:true,cwd:scope.cwd}),
    personalTarget(path) {
      if (/^\.codex\/(?:AGENTS(?:\.override)?\.md|skills\/[a-z0-9-]{1,64}\/SKILL\.md)$/.test(path))
        return path.slice('.codex/'.length);
    },
  },
} satisfies AgentCapabilities;
export const codexPlugin=defineComponent({
  name:'agent.codex',isCurrent:()=>!!process.env.CODEX_THREAD_ID,revision:10,product:codex.id,layout:{instructionTarget:codex.surface.instructionTarget,skillDirectories:codex.surface.skillDirectories},canExecute:!!codex.sessions,
  apply(ctx){ctx.provide('agent.codex',codex);},
});
