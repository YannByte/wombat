import {workspaceLayout,type Layout} from './domain/workspace-target.js';
import {defineComponent} from 'cordis';
import type {ApprovalProvider} from '@wombat/runtime';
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

// Bind discovery only for operations that need current workspace facts.
export const workspaceFactsPlugin=defineComponent({
  name:'workspace.facts',revision:1,inject:['workspace','workspaceAgent'],
  apply(ctx) {
    ctx.provide('workspaceFacts',ctx.workspace.service.facts.forAgent(ctx.workspaceAgent.static));
  },
});

export function workspacePlugin(approvalFor:ApprovalProvider,layouts:readonly Layout[]) {
  const layout=workspaceLayout(layouts);
  return defineComponent({
    name:'core.workspace', revision:10,configuration:{
      imports:JSON.stringify(layout.imports.map(({entries,revision})=>[entries,revision])),
      instructions:JSON.stringify([...new Set(layouts.map(item=>item.instructionTarget))].sort()),
      directories:JSON.stringify([...layout.directories].sort()),
    },
    inject:['workspaceStorage','requestSignal'],
    apply(ctx,{fingerprint}:{fingerprint:string}) {
      const storage=ctx.workspaceStorage;
      const workspace=Object.assign(storage.bind(null),{files:{...storage.files,layout},leases:storage.leases});
      ctx.provide('workspace',workspaceOperationsFor(workspace,approvalFor,ctx.requestSignal,fingerprint));
    },
  });
}
