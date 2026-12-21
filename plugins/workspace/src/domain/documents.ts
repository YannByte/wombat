import path from 'node:path';
import type {ImportResolver} from '../ports/agent.js';
import {scanDocument} from './markdown.js';
import {scopedPath,type Files,type Source} from './workspace-inventory.js';

type Link=ReturnType<typeof scanDocument>['links'][number];
type Dependency={link:Link;value:string;target?:string;required:boolean};
type Document={file:Source;parent?:Document};

// The same agent resolution drives both the asset graph and revision guards.
export function resolveImports(files:Files,project:string,roots:Source[],resolve?:ImportResolver) {
  const {facts,sources}=resolve?.(files,project,roots)??{facts:[],sources:roots};
  const links=facts.map(({from,target,state,locator,evidence})=>({
    from,locator,line:evidence[0]?.line,required:true,follow:state==='present',
    observed:target && {...target,state},
  }));
  return {facts,sources,links};
}

// Resolve literal references once. The consumer decides which dependencies
// are readable (generated paths, conditional links and revision limits).
export function* documentsFrom(files:Files,project:string,roots:Source[],
    follow:(file:Source,dependency:Dependency)=>Source|undefined,visited=new Set<string>()) {
  const queue:Document[]=roots.map(file=>({file}));
  const queued=new Set(roots.map(file=>file.source));
  for (const document of queue) {
    const {file}=document;
    files.checkCancellation();
    if (visited.has(file.source)) continue;
    visited.add(file.source);
    const parsed=scanDocument(file);
    const links=parsed.links.map(link=>{
      let value=link.target.split('#')[0]!;
      let target:string|undefined;
      try {
        value=decodeURIComponent(value);
        if (!value.includes('\\')) target=scopedPath(project,path.dirname(file.source),value);
      } catch { /* Preserve unresolved references as evidence. */ }
      const dependency={link,value,target,required:link.dependency&&!link.conditional};
      const observed=follow(file,dependency);
      if (link.dependency && /\.md$/i.test(value) && observed?.text!==undefined &&
          !queued.has(observed.source) && !visited.has(observed.source)) {
        queued.add(observed.source);
        queue.push({file:observed,parent:document});
      }
      return {...dependency,observed};
    });
    const ancestors=()=>{
      const chain:Source[]=[];
      for (let node=document.parent;node;node=node.parent) chain.push(node.file);
      return chain;
    };
    yield {file,links,commands:parsed.commands,ancestors};
  }
}
