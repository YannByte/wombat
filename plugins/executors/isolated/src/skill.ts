import {digest,type ExecutionScope,type AgentSessions} from '@wombat/runtime';
import {CoreError} from '@wombat/protocol/shared';
import type {SkillExecutor} from '@wombat/evaluation';

export const openSkill=(providers:AgentSessions,execute:ExecutionScope):SkillExecutor=>(create,id,reserve)=>{
  const sessions=providers.session(id);
  const discovery=providers.discovery(id);
  const agent=sessions && discovery?{sessions,discovery}:undefined;
  const sandbox=create();
  function native(signal:AbortSignal) {
    signal.throwIfAborted();
    if (!agent) throw new CoreError('ISOLATED_EXECUTION_UNAVAILABLE','Missing native Skill agent.');
    return agent;
  }
  return {
    close:()=>sandbox.close(),
    side(label,contents) {
      const {home,root}=sandbox.side(label,contents);
      agent?.discovery.prepare(home);
      return {
        root,
        version:signal=>native(signal).discovery.version(home,root,signal),
        list:signal=>native(signal).discovery.list(home,root,signal),
        async observe(model,skill,text,task,signal,settings) {
          const provider=native(signal);
          if (task.kind==='explicit'&&!skill) return {evidence:'unavailable',reason:'Target Skill is unavailable for explicit invocation.'};
          const result=await execute({signal,deadline:performance.now()+30000,
            budget:reserve?{reserveSession:reserve}:undefined},async child=>{
            child.signal.throwIfAborted();
            child.budget?.reserveSession();
            const session=await provider.sessions.open({access:'workspace-read',home,cwd:root,model,settings,signal:child.signal});
            try { return await session.send({text:task.prompt,skill:task.kind==='explicit'?skill:undefined}); }
            finally { await session.close(); }
          });
          if (signal.aborted) throw new CoreError('CANCELLED','Skill verification was interrupted.');
          const {threadId,turnId,usage}=result;
          const scope={threadId,turnId,usage};
          if (result.status!=='completed') return {...scope,evidence:'unavailable',reason:result.reason};
          const expected=text===null?undefined:digest(text.trimEnd());
          const read=skill && expected && result.reads?.find(item=>item.path===skill.path && item.sha256===expected);
          if (read) return {...scope,evidence:'native_read',itemId:read.itemId};
          if (result.observationComplete && task.kind!=='explicit') return {...scope,evidence:'complete_observation'};
          return {...scope,evidence:'unavailable',reason:'The agent could not establish a Skill read or a complete negative observation.'};
        },
      };
    },
  };
};
