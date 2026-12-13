import {defineComponent,type Context} from 'cordis';
import type {Host} from '@wombat/workspace';
import {readSessions,type HostSessions,type SessionProvider,type Binding} from '@wombat/runtime';
import type {HostCapabilities} from './surface.js';
import {workspaceSurface} from './native.js';
import {codexPlugin} from './codex/plugin.js';
import {claudeCodePlugin} from './claude-code/plugin.js';
import {dshPlugin} from './dsh/plugin.js';

declare module 'cordis' {
  interface Context {
    [name:`host.${string}`]:HostCapabilities;
  }
}


export const providers={codex:codexPlugin,'claude-code':claudeCodePlugin,dsh:dshPlugin};
export const layouts=Object.values(providers).map(plugin=>plugin.layout);
export const supportsTaskExecution=(host:Host)=>providers[host].canExecute;

export function workspaceHosts(ids:readonly Host[]) {
  const selected=ids.map(id=>providers[id]);
  const view=defineComponent({
    name:'host.surfaces',revision:2,inject:selected.map(plugin=>plugin.name),
    bindings:selected.map(plugin=>({consumer:'workspace',port:'workspaceHost',role:'static',provider:plugin.name})),
    apply(ctx){
      ctx.provide('workspaceHost',workspaceSurface(selected.map(plugin=>ctx[plugin.name as `host.${Host}`]),ids[0]));
    },
  });
  return [...selected,view];
}

function provideSessions(ctx:Context,primary:Host|undefined,selected:HostSessions) {
  const execution:HostSessions={
    session:id=>id===primary?selected.session(id):undefined,
    discovery:id=>id===primary?selected.discovery(id):undefined,
  };
  ctx.provide('hostSessions',execution);
  ctx.provide('sessionChecks',{
    binding(id) {
      const provider=execution.session(id);
      return provider && {bind:provider.bind.bind(provider,'workspace-write')};
    },
    canProbeSkill:id=>!!(execution.session(id) && execution.discovery(id)),
  });
}

type Profile=Pick<Binding,'models'|'effort'|'speed'>;
export function sessionsFor(primary:Host,execution:Profile={}) {
  return defineComponent({
    name:'host.sessions',revision:8,inject:['host.'+primary],
    bindings:[{consumer:'executor',port:'hostSessions',role:'execution',provider:'host.'+primary,...execution}],
    apply(ctx) {
      const product=ctx[`host.${primary}`];
      provideSessions(ctx,primary,{
        session:()=>product.sessions,
        discovery:()=>product.skill,
      });
    },
  });
}

// Expose only the selected host, and never pass its writable provider to a reader.
export function readSessionsFor(id:Host,role:'proposal'|'reflection'|'review'|'draft',profile:Profile={}) {
  return defineComponent({
    name:role==='review'?'host.review':'host.read',revision:4,inject:['host.'+id],
    bindings:[{consumer:role==='review'||role==='draft'?'evaluation':'improvement',
      port:role==='review'?'reviewHost':'readHost',role,provider:'host.'+id,...profile}],
    apply(ctx) {
      const provider=ctx[`host.${id}`].sessions;
      const reader=provider && readSessions(provider);
      ctx.provide(role==='review'?'reviewHost':'readHost',name=>name===id?reader:undefined);
    },
  });
}

export function experimentHost(sessions:SessionProvider,reviewerModel:string) {
  return defineComponent({
    name:'experiment.host',revision:6,configuration:{reviewerModel},
    apply(ctx) {
      const read=(id:Host)=>id==='codex'?readSessions(sessions):undefined;
      ctx.provide('readHost',read);
      ctx.provide('reviewHost',read);
      provideSessions(ctx,'codex',{
        session:id=>id==='codex'?sessions:undefined,
        discovery:()=>undefined,
      });
    },
  });
}
