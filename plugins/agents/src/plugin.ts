import {defineComponent,type Context} from 'cordis';
import type {Agent} from '@wombat/workspace';
import {readSessions,type AgentSessions,type SessionProvider,type Binding} from '@wombat/runtime';
import type {AgentCapabilities} from './surface.js';
import {workspaceSurface} from './native.js';
import {codexPlugin} from './codex/plugin.js';
import {claudeCodePlugin} from './claude-code/plugin.js';
import {dshPlugin} from './dsh/plugin.js';

declare module 'cordis' {
  interface Context {
    [name:`agent.${string}`]:AgentCapabilities;
  }
}


export const providers={codex:codexPlugin,'claude-code':claudeCodePlugin,dsh:dshPlugin};
export const isAgent=(id:string):id is Agent=>Object.hasOwn(providers,id);
export function currentAgent():Agent|undefined {
  const current=Object.values(providers).filter(plugin=>'isCurrent' in plugin && plugin.isCurrent());
  return current.length===1?current[0].product:undefined;
}
export const layouts=Object.values(providers).map(plugin=>plugin.layout);
export const supportsTaskExecution=(agent:Agent)=>providers[agent].canExecute;

export function workspaceAgents(ids:readonly Agent[]) {
  const selected=ids.map(id=>providers[id]);
  const view=defineComponent({
    name:'agent.surfaces',revision:2,inject:selected.map(plugin=>plugin.name),
    bindings:selected.map(plugin=>({consumer:'workspace',port:'workspaceAgent',role:'static',provider:plugin.name})),
    apply(ctx){
      ctx.provide('workspaceAgent',workspaceSurface(selected.map(plugin=>ctx[plugin.name as `agent.${Agent}`]),ids[0]));
    },
  });
  return [...selected,view];
}

function provideSessions(ctx:Context,primary:Agent|undefined,selected:AgentSessions) {
  const execution:AgentSessions={
    session:id=>id===primary?selected.session(id):undefined,
    discovery:id=>id===primary?selected.discovery(id):undefined,
  };
  ctx.provide('agentSessions',execution);
  ctx.provide('sessionChecks',{
    binding(id) {
      const provider=execution.session(id);
      return provider && {bind:provider.bind.bind(provider,'workspace-write')};
    },
    canProbeSkill:id=>!!(execution.session(id) && execution.discovery(id)),
  });
}

type Profile=Pick<Binding,'models'|'effort'|'speed'>;
export function sessionsFor(primary:Agent,execution:Profile={}) {
  return defineComponent({
    name:'agent.sessions',revision:9,inject:['agent.'+primary],
    bindings:[{consumer:'executor',port:'agentSessions',role:'execution',provider:'agent.'+primary,...execution}],
    apply(ctx) {
      const product=ctx[`agent.${primary}`];
      provideSessions(ctx,primary,{
        session:()=>product.sessions,
        discovery:()=>product.skill,
      });
    },
  });
}

// Expose only the selected agent, and never pass its writable provider to a reader.
export function readSessionsFor(id:Agent,role:'proposal'|'reflection'|'review'|'draft',profile:Profile={}) {
  return defineComponent({
    name:role==='review'?'agent.review':'agent.read',revision:5,inject:['agent.'+id],
    bindings:[{consumer:role==='review'||role==='draft'?'evaluation':'improvement',
      port:role==='review'?'reviewAgent':'readAgent',role,provider:'agent.'+id,...profile}],
    apply(ctx) {
      const reader=ctx[`agent.${id}`].readOnly;
      ctx.provide(role==='review'?'reviewAgent':'readAgent',name=>name===id?reader:undefined);
    },
  });
}

export function experimentAgent(sessions:SessionProvider,reviewerModel:string) {
  return defineComponent({
    name:'experiment.agent',revision:6,configuration:{reviewerModel},
    apply(ctx) {
      const read=(id:Agent)=>id==='codex'?readSessions(sessions):undefined;
      ctx.provide('readAgent',read);
      ctx.provide('reviewAgent',read);
      provideSessions(ctx,'codex',{
        session:id=>id==='codex'?sessions:undefined,
        discovery:()=>undefined,
      });
    },
  });
}
