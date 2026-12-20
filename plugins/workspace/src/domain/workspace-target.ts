import type {StoragePort} from '@wombat/runtime';
import type {AssetStoreFiles} from '../storage.js';

import {componentFile,type ComponentFile} from './components.js';
import {isSafeFile} from './material-path.js';
import type {ImportResolver} from '../ports/agent.js';

export type Layout=Readonly<{
  product?:string;
  pythonSyntax?:(text:string)=>boolean;
  component?:(path:string)=>ComponentFile|undefined;
  componentPaths?:readonly string[];
  instructionTarget:string;
  instructionAliases?:readonly string[];
  skillDirectories:readonly string[];
  imports?:{entries:readonly string[];revision:number;resolve:ImportResolver};
}>;
export function workspaceLayout(layouts:readonly Layout[]) {
  const entries=new Set(layouts.map(item=>item.instructionTarget));
  const instructions=(item:Layout)=>[item.instructionTarget,...(item.instructionAliases??[])];
  const editable=new Set(layouts.flatMap(instructions));
  // A Skill can reference its enclosing instruction file. Do not open the
  // rest of a hidden Agent directory to edits or dependency collection.
  const parents=new Set(layouts.flatMap(item=>item.skillDirectories.flatMap(dir=>
    instructions(item).map(name=>dir.split('/')[0]+'/'+name))));
  const directories=Object.freeze([...new Set(layouts.flatMap(item=>item.skillDirectories))]);
  const isSkill=(name:string)=>skillTarget.test(name)&&directories.some(root=>name.startsWith(root+'/'));
  function skillOwner(agent:string,name:string) {
    const layout=layouts.find(item=>item.product===agent);
    const root=layout?.skillDirectories.find(dir=>name.startsWith(dir+'/'));
    if (root && component(agent,name)) return root+'/'+name.slice(root.length+1).split('/')[0]+'/SKILL.md';
  }
  const imports=layouts.flatMap(layout=>layout.imports?[layout.imports]:[]);
  // Match the native entry name only for editing. A trial started at the
  // workspace root cannot assume a descendant's instructions are loaded.
  function editEntry(name:string) {
    if (!isSafeFile(name,directories,parents)) return undefined;
    if (isSkill(name)) return name;
    const entry=name.slice(name.lastIndexOf('/')+1);
    return editable.has(entry) ? entry : undefined;
  }
  function component(agent:string,name:string) {
    const layout=layouts.find(item=>item.product===agent);
    if (!layout) return;
    const entry=editEntry(name);
    return componentFile(layout,entry && !isSkill(name)?entry:name);
  }
  const sessionRole=(name:string)=>layouts.some(layout=>{
    const file=layout.component?.(name);
    return file?.trial==='session' && file.components.includes('subagent');
  });
  const revisionEntry=(name:string)=>!!editEntry(name)||layouts.some(layout=>!!componentFile(layout,name));
  return Object.freeze({directories,forAgent:(agent:string)=>layouts.find(l=>l.product===agent),isSkill,skillOwner,imports,editEntry,component,sessionRole,revisionEntry,accepts:(name:string)=>entries.has(name)||isSkill(name)});
}
export type WorkspaceLayout=ReturnType<typeof workspaceLayout>;
export type AssetFiles=AssetStoreFiles & {readonly layout:WorkspaceLayout};
export type WorkspaceStorage=StoragePort<AssetFiles>;

// Structural check only. A registered layout must also own the directory.
export const skillTarget = /^[^/]+\/skills\/[a-z0-9]+(?:-[a-z0-9]+)*\/SKILL\.md$/;
