import {defineComponent} from 'cordis';
import {openSkill} from './skill.js';
import {localExecutor} from './trial.js';

export const executorPlugin=defineComponent({
  name:'executor.isolated',revision:8,inject:['agentSessions','executionScope'],
  apply(ctx) {
    const sessions=ctx.agentSessions;
    ctx.provide('executor',localExecutor(id=>sessions.session(id),ctx.executionScope));
    ctx.provide('openSkill',openSkill(sessions,ctx.executionScope));
  },
});
