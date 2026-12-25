import {CoreError} from '@wombat/runtime/contracts';
import {workspaceLayout,type Layout} from './domain/workspace-target.js';
import {defineComponent} from 'cordis';
import type {ScopeProvider} from '@wombat/runtime';
import type {Agent} from './domain/workspace-inventory.js';
import type {WorkspaceAgentProvider} from './ports/agent.js';
import type {WorkspaceFactReader} from './service.js';
import type {WorkspacePersistence} from './storage.js';
import {workspaceOperationsFor,type WorkspaceAgent} from './operations.js';

declare module 'cordis' {
  interface Context {
    workspaceAgent:WorkspaceAgent;
    workspaceFacts:WorkspaceFactReader;
    workspaceStorage:WorkspacePersistence;
    workspace:ReturnType<typeof workspaceOperationsFor>;
  }
}

function dispatchWorkspaceAgent(products:readonly WorkspaceAgentProvider[],fallback:Agent):WorkspaceAgent {
  const product=(agent:Agent)=>{
    const selected=products.find(p=>p.id===agent);
    if (!selected) throw new CoreError('CAPABILITY_UNAVAILABLE','Missing agent: '+agent);
    return selected;
  };
  const adapter=(agent:Agent)=>product(agent).static;
  return {source:id=>product(id).source,history:id=>product(id).source?.history,static:{
    instructionTarget:id=>adapter(id).instructionTarget,
    matchesLayout:(id,target)=>adapter(id).matchesLayout(target),
    skillConflict:(id,target,others)=>adapter(id).skillConflict(target,others),
    personalTarget:(id,filePath)=>adapter(id).personalTarget?.(filePath),
    supportsOverlay:id=>adapter(id).supportsOverlay,
    surface:id=>adapter(id).surface,
    directories:id=>adapter(id).skillDirectories,
    defaultAgent:(files,project,versions)=>products.find(p=>p.static.matches?.(files,project,versions[p.id]))?.id??fallback,
    bundle:(files,scope,file)=>adapter(scope.agent).bundle?.(files,scope,file)??[],
    configuration:(files,scope)=>adapter(scope.agent).configuration(files,scope),
    instructions:(files,scope,config)=>adapter(scope.agent).instructions(files,scope,config),
    imports:id=>adapter(id).imports,
    skills:(files,scope,roots)=>adapter(scope.agent).skills(files,scope,roots),
    observe:(files,scope,hooks,config,task,selected)=>adapter(scope.agent).observe(files,scope,hooks,config,task,selected),
  }};
}

export function workspaceAgentsPlugin(selected:readonly {readonly name:string;readonly product:Agent}[]) {
  return defineComponent({
    name:'agent.surfaces',revision:3,inject:selected.map(plugin=>plugin.name),
    bindings:selected.map(plugin=>({consumer:'workspace',port:'workspaceAgent',role:'static',provider:plugin.name})),
    apply(ctx){
      ctx.provide('workspaceAgent',dispatchWorkspaceAgent(selected.map(plugin=>ctx[plugin.name as `agent.${Agent}`] as unknown as WorkspaceAgentProvider),selected[0].product));
    },
  });
}

// Bind discovery only for operations that need current workspace facts.
export const workspaceFactsPlugin=defineComponent({
  name:'workspace.facts',revision:6,inject:['workspace','workspaceAgent'],
  apply(ctx) {
    ctx.provide('workspaceFacts',ctx.workspace.service.facts.forAgent(ctx.workspaceAgent.static));
  },
});

export function workspacePlugin(scopeFor:ScopeProvider,layouts:readonly Layout[]) {
  const layout=workspaceLayout(layouts);
  return defineComponent({
    name:'core.workspace', revision:26,configuration:{
      surfaces:JSON.stringify([...new Set(layouts.map(item=>JSON.stringify([item.product,item.instructionTarget,
        item.skillDirectories,item.instructionAliases,!!item.component,!!item.pythonSyntax])))].sort()),
      imports:JSON.stringify(layout.imports.map(({entries,revision})=>[entries,revision])),
      instructionAliases:JSON.stringify([...new Set(layouts.flatMap(item=>item.instructionAliases??[]))].sort()),
      instructions:JSON.stringify([...new Set(layouts.map(item=>item.instructionTarget))].sort()),
      directories:JSON.stringify([...layout.directories].sort()),
    },
    inject:['workspaceStorage','requestSignal'],
    apply(ctx,{fingerprint}:{fingerprint:string}) {
      const storage=ctx.workspaceStorage;
      const workspace=Object.assign(storage.bind(null),{files:{...storage.files,layout},leases:storage.leases});
      ctx.provide('workspace',workspaceOperationsFor(workspace,scopeFor,ctx.requestSignal,fingerprint));
    },
  });
}
