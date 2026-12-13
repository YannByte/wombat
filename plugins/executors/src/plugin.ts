import {defineComponent} from 'cordis';
import {openSkill} from './skill.js';
import {localExecutor} from './trial.js';

export const executorPlugin=defineComponent({
  name:'executor.isolated',revision:7,inject:['hostSessions','executionScope'],
  apply(ctx) {
    const sessions=ctx.hostSessions;
    ctx.provide('executor',localExecutor(id=>sessions.session(id),ctx.executionScope));
    ctx.provide('openSkill',openSkill(sessions,ctx.executionScope));
  },
});
