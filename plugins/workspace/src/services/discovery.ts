import path from 'node:path';
import {CoreError} from '@wombat/protocol/contracts';
import type {AssetFiles} from '../domain/workspace-target.js';

// Expand only patterns supplied by a registered layout. Never follow a link
// or walk an entire project to infer permission from file contents.
export function discoverComponents(io:AssetFiles,project:string,agent:string) {
  const layout=io.layout.forAgent(agent);
  if (!layout) throw new CoreError('CAPABILITY_UNAVAILABLE','Missing Agent layout.');
  const fixed=layout.componentPaths??[];
  const root=io.canonical(project);
  const names=new Set<string>();
  let remaining=2048;
  function visit(parts:string[],base='') {
    const [part,...tail]=parts;
    const folder=path.join(root,base);
    const star=part.indexOf('*');
    const entries=star<0?[{name:part}]:io.entries(folder);
    for (const {name} of entries) {
      if (--remaining<0) throw new CoreError('RESOURCE_LIMIT','Specify the files to improve.');
      if (star>=0 && (!name.startsWith(part.slice(0,star)) || !name.endsWith(part.slice(star+1)))) continue;
      const relative=base?base+'/'+name:name;
      const file=path.join(root,relative);
      const stat=io.stat(file,{throwIfNoEntry:false});
      if (!stat) {
        // A fixed native file may be created. Never invent names for wildcards.
        const missing=[relative,...tail].join('/');
        if (fixed.includes(missing) && !missing.includes('*') && io.layout.component(agent,missing)) names.add(missing);
        continue;
      }
      if (stat.isSymbolicLink() || io.canonical(file)!==file) continue;
      if (tail.length && stat.isDirectory()) visit(tail,relative);
      else if (!tail.length && stat.isFile() && io.layout.component(agent,relative)) names.add(relative);
    }
  }
  for (const pattern of [layout.instructionTarget,...layout.instructionAliases??[],...fixed,
      'scripts/*',...layout.skillDirectories.flatMap(dir=>[dir+'/*/SKILL.md',dir+'/*/scripts/*'])])
    visit(pattern.split('/'));
  return [...names].sort().map(name=>({path:name,components:io.layout.component(agent,name)!.components}));
}
