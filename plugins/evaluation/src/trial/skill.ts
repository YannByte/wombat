import {defaultTrialTimeoutMs} from '../session-budget.js';
import {digest,type ExecutionScope,type SkillSessions} from '@wombat/runtime';
import {CoreError} from '@wombat/runtime/contracts';
import type {SkillProbeFactory} from './skill-port.js';

// Both activation probes and task turns compare the observed output of a read
// with the selected Skill at its exact sandbox path.
export function matchesSkillRead(read:{path:string;sha256:string},target:string,text:string){
  return read.path===target&&read.sha256===digest(text.trimEnd());
}

export const openSkill=(providers:SkillSessions,execute:ExecutionScope):SkillProbeFactory=>(create,id,reserve,trialTimeoutMs=defaultTrialTimeoutMs)=>{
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
          const result=await execute({signal,deadline:performance.now()+trialTimeoutMs,
            budget:reserve?{reserveSession:reserve}:undefined},async child=>{
            child.signal.throwIfAborted();
            child.budget?.reserveSession();
            const timedOut=()=>!signal.aborted && child.signal.reason?.name==='TimeoutError';
            try {
              const session=await provider.sessions.open({home,cwd:root,model,settings,signal:child.signal});
              try {
                const turn=await session.send({text:task.prompt,skill:task.kind==='explicit'?skill:undefined});
                return timedOut()?{...turn,status:'aborted' as const,reason:'EVALUATION_TIMEOUT'}:turn;
              } finally { await session.close(); }
            } catch (error) {
              if (timedOut()) throw new CoreError('EVALUATION_TIMEOUT','Skill probe timed out.');
              throw error;
            }
          });
          if (signal.aborted) throw new CoreError('CANCELLED','Skill verification was interrupted.');
          const {threadId,turnId,usage}=result;
          const scope={threadId,turnId,usage};
          if (result.status!=='completed') return {...scope,evidence:'unavailable',reason:result.reason};
          const read=skill && text!==null && result.reads?.find(item=>matchesSkillRead(item,skill.path,text));
          if (read) return {...scope,evidence:'native_read',itemId:read.itemId};
          if (result.observationComplete && task.kind!=='explicit') return {...scope,evidence:'complete_observation'};
          return {...scope,evidence:'unavailable',reason:'The agent could not establish a Skill read or a complete negative observation.'};
        },
      };
    },
  };
};
