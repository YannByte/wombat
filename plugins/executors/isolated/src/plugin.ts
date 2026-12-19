import {defineComponent} from 'cordis';
import {openSkill} from './skill.js';
import {localExecutor} from './trial.js';

export const executorPlugin=(task:boolean)=>defineComponent({
  name:'executor.isolated',revision:9,inject:['agentSessions','executionScope',...task?['environment']:[]],
  apply(ctx) {
    const sessions=ctx.agentSessions;
    if (task) ctx.provide('executor',localExecutor(id=>sessions.session(id),ctx.executionScope,ctx.environment));
    ctx.provide('openSkill',openSkill(sessions,ctx.executionScope));
  },
});
