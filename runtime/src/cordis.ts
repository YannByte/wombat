import {structuredCall,type StructuredCall} from './call.js';
import type {ExecutionScope,RunContext} from './operations.js';
import { Context, Inject, defineComponent, type Component } from 'cordis';
import { CoreError, type AgentId } from '@wombat/protocol/shared';
import { fingerprint } from './services/operation.js';
import type { AgentSessions, ReadProvider, SessionProvider, SkillDiscovery } from './session.js';

interface AgentSessionCapability {
  readonly sessions?:SessionProvider;
  readonly skill?:SkillDiscovery;
  readonly readOnly?:ReadProvider;
}

declare module 'cordis' {
  interface Context {
    [name:`agent.${string}`]:AgentSessionCapability;
    structuredCall:StructuredCall;
    environmentCheck:import('./environment.js').EnvironmentCheck;
    environment:Pick<import('./environment.js').EnvironmentProvider,'prepare'>;
    skillSessions:import('./session.js').SkillSessions;
    sessionChecks:import('./session.js').SessionChecks;
    agentSessions:import('./session.js').AgentSessions;
    reviewAgent:import('./session.js').ReadAgent;
    readAgent:import('./session.js').ReadAgent;
    requestSignal: AbortSignal;
    executionScope:ExecutionScope;
  }
}

export const callPlugin=defineComponent({
  name:'runtime.structured-call',revision:5,inject:['executionScope'],
  apply(ctx){ctx.provide('structuredCall',structuredCall(ctx.executionScope));},
});

function provideSessions(ctx:Context,primary:AgentId|undefined,selected:AgentSessions,needs:SessionNeeds) {
  const execution:AgentSessions={
    session:id=>id===primary?selected.session(id):undefined,
    discovery:id=>id===primary?selected.discovery(id):undefined,
  };
  if (needs.task) ctx.provide('agentSessions',execution);
  if (needs.skill) ctx.provide('skillSessions',{
    discovery:execution.discovery,
    session(id) {
      const provider=execution.session(id);
      return provider && {open:({home,cwd,model,settings,signal})=>
        provider.open({access:'workspace-read',home,cwd,model,settings,signal})};
    },
  });
  ctx.provide('sessionChecks',{
    binding(id) {
      const provider=execution.session(id);
      return provider && {bind:provider.bind.bind(provider,'workspace-write')};
    },
    canProbeSkill:id=>!!(execution.session(id) && execution.discovery(id)),
  });
}

type SessionProfile=Pick<Binding,'models'|'effort'|'speed'>;
type SessionNeeds={task:boolean;skill:boolean};
export function sessionsFor(primary:AgentId,execution:SessionProfile={},needs:SessionNeeds={task:true,skill:false}) {
  const ports=['sessionChecks',...needs.task?['agentSessions']:[],...needs.skill?['skillSessions']:[]];
  return defineComponent({
    name:'agent.sessions',revision:10,inject:['agent.'+primary],
    bindings:ports.map(port=>({consumer:'evaluation',port,role:'execution',provider:'agent.'+primary,...execution})),
    apply(ctx) {
      const product=ctx[`agent.${primary}`];
      provideSessions(ctx,primary,{
        session:()=>product.sessions,
        discovery:()=>product.skill,
      },needs);
    },
  });
}

// Expose only the selected agent, and never pass its writable provider to a reader.
export function readSessionsFor(id:AgentId,role:'proposal'|'reflection'|'review'|'draft'|'diagnoser',profile:SessionProfile={}) {
  return defineComponent({
    name:role==='review'?'agent.review':'agent.read',revision:5,inject:['agent.'+id],
    bindings:[{consumer:role==='diagnoser'?'diagnosis':role==='review'||role==='draft'?'evaluation':'improvement',
      port:role==='review'?'reviewAgent':'readAgent',role,provider:'agent.'+id,...profile}],
    apply(ctx) {
      const reader=ctx[`agent.${id}`].readOnly;
      ctx.provide(role==='review'?'reviewAgent':'readAgent',name=>name===id?reader:undefined);
    },
  });
}

// Role-specific selections are separate even when the same provider implements both ports.
export interface Binding {
  consumer:string;
  port:string;
  role:string;
  provider:string;
  models?:readonly string[];
  effort?:string;
  speed?:string;
}

interface ComponentIdentity {
  bindings?:readonly Binding[];
  name: string;
  revision: number;
  configuration?: Readonly<Record<string, string | number | boolean>>;
}

// Each group extends its prerequisite's identity. An unrelated operation or
// the registration order of independent components cannot change a plan.
export function assemblyFingerprint(selected: readonly (Component.Object & ComponentIdentity)[], parent?: string) {
  const bindings=selected.map(({name,revision,configuration,inject,bindings:ports})=>{
    if (!name || !Number.isSafeInteger(revision) || revision<1)
      throw new CoreError('INVALID_ARGUMENT','Invalid binding identity.');
    const dependencies=Object.keys(Inject.resolve(inject));
    for (const binding of ports??[]) {
      if (!binding.consumer||!binding.port||!binding.role||!dependencies.includes(binding.provider))
        throw new CoreError('INVALID_ARGUMENT','A selected port needs a declared provider.');
    }
    return {name,revision,configuration:configuration??{},inject:dependencies,ports:ports??[]};
  });
  return fingerprint({parent,bindings:bindings.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)});
}

// Cordis starts fibers when their native dependencies become available.
// A settled fiber may still be pending. Never dispatch an incomplete group.
export async function mount(ctx:Context, selected:readonly (Component.Object<{fingerprint:string}> & ComponentIdentity)[], parent?:string) {
  check(ctx.requestSignal);
  const fingerprint=assemblyFingerprint(selected,parent);
  const fibers=selected.map(component=>ctx.use(component,{fingerprint}));
  do {
    await Promise.all(fibers);
  } while (fibers.some(fiber=>fiber.inertia));
  const pending=fibers.filter(fiber=>!fiber.isReady);
  if (pending.length) {
    // A dependency can activate and fail after its first await resolved as
    // pending. Ask the settled fibers for the original activation error.
    await Promise.all(pending);
    const names=pending.map(fiber=>fiber.name+' ('+Object.keys(fiber.inject).join(', ')+')');
    throw new CoreError('CAPABILITY_UNAVAILABLE','Unresolved Cordis dependencies: '+names.join(', '));
  }
  check(ctx.requestSignal);
  return fingerprint;
}

function check(signal:AbortSignal) {
  if (signal.aborted) throw new CoreError('CANCELLED','Cancelled');
}

// A native child fiber owns each invocation. Siblings share the parent's
// cancellation and reservation authority, never each other's lifetime.
const execution=defineComponent({
  name:'runtime.execution',
  apply(ctx,{lifetime}:{lifetime:AbortController}) {
    ctx.effect(()=>()=>lifetime.abort());
  },
});

function executionScope(ctx:Context,parent:AbortSignal):ExecutionScope {
  return async <T>(run:RunContext,work:(child:RunContext)=>Promise<T>,release?:()=>void)=>{
    const lifetime=new AbortController();
    const fiber=ctx.use(execution,{lifetime});
    try {
      await fiber;
      if (!fiber.isReady) throw new CoreError('CAPABILITY_UNAVAILABLE','Execution scope is unavailable.');
      const remaining=Math.ceil(run.deadline-performance.now());
      const timeout=remaining>0 ? AbortSignal.timeout(remaining) : AbortSignal.abort(new DOMException('Expired','TimeoutError'));
      const signal=AbortSignal.any([parent,run.signal,lifetime.signal,timeout]);
      const cleanup=release && fiber.ctx.effect(()=>release);
      let primary:{error:unknown}|undefined;
      try {
        return await work(Object.freeze({...run,signal}));
      } catch (error) {
        primary={error};
        throw error;
      } finally {
        lifetime.abort();
        try { await cleanup?.(); }
        catch (error) {
          if (primary) throw new AggregateError([primary.error,error],'Execution and cleanup failed',{cause:primary.error});
          throw error;
        }
      }
    } finally {
      await fiber.dispose();
    }
  };
}

// Keep the signal provider alongside its consumers. Cordis waits for a
// provider's dependents before it releases that fiber's child components.
const request=defineComponent({
  name:'runtime.request',
  apply(ctx,{signal}:{signal:AbortSignal}) {
    ctx.provide('requestSignal',signal);
    ctx.provide('executionScope',executionScope(ctx,signal));
  },
});

export async function runRequest<T>(signal:AbortSignal|undefined, invoke:(ctx:Context)=>Promise<T>|T):Promise<T> {
  const ctx=new Context();
  const lifetime=new AbortController();
  const active=signal?AbortSignal.any([signal,lifetime.signal]):lifetime.signal;
  const failures:unknown[]=[];
  let primary:{error:unknown}|undefined;
  let releasing=false;
  // Fiber reports teardown failures through its logger. Keep the exporter
  // alive through the root disposal so these reach the caller as well.
  const remove=ctx.logger.exporter({export(message) {
    if (releasing && message.type==='error') failures.push(message.args[0]);
  }});
  ctx.fiber.leak(remove);
  try {
    check(active);
    await ctx.use(request,{signal:active});
    const result=await invoke(ctx);
    check(active);
    return result;
  } catch (error) {
    primary={error};
    throw error;
  } finally {
    releasing=true;
    lifetime.abort();
    let timer:ReturnType<typeof setTimeout>|undefined;
    try {
      await Promise.race([ctx.fiber.dispose(),new Promise<never>((_,reject)=>{
        timer=setTimeout(()=>reject(new CoreError('CLEANUP_TIMEOUT','Plugin cleanup timed out')),5000);
      })]);
    } catch (error) {
      failures.push(error);
    } finally {
      clearTimeout(timer);
      remove();
    }
    if (failures.length) {
      if (primary) throw new AggregateError([primary.error,...failures],'Operation and cleanup failed',{cause:primary.error});
      if (failures.length===1) throw failures[0];
      throw new AggregateError(failures,'Plugin cleanup failed');
    }
  }
}
