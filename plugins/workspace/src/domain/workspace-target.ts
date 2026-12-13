import type {StoragePort} from '@wombat/runtime';
import type {AssetStoreFiles} from '../storage.js';

import type {ImportResolver} from '../ports/agent.js';

export type Layout=Readonly<{
  instructionTarget:string;
  skillDirectories:readonly string[];
  imports?:{entries:readonly string[];revision:number;resolve:ImportResolver};
}>;
export function workspaceLayout(layouts:readonly Layout[]) {
  const entries=new Set(layouts.map(item=>item.instructionTarget));
  const directories=Object.freeze([...new Set(layouts.flatMap(item=>item.skillDirectories))]);
  const isSkill=(name:string)=>skillTarget.test(name)&&directories.some(root=>name.startsWith(root+'/'));
  const imports=layouts.flatMap(layout=>layout.imports?[layout.imports]:[]);
  return Object.freeze({directories,isSkill,imports,accepts:(name:string)=>entries.has(name)||isSkill(name)});
}
export type WorkspaceLayout=ReturnType<typeof workspaceLayout>;
export type AssetFiles=AssetStoreFiles & {readonly layout:WorkspaceLayout};
export type WorkspaceStorage=StoragePort<AssetFiles>;

// Structural check only. A registered layout must also own the directory.
export const skillTarget = /^[^/]+\/skills\/[a-z0-9]+(?:-[a-z0-9]+)*\/SKILL\.md$/;
