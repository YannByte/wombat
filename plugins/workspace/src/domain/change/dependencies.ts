import path from 'node:path';
import { CoreError } from '@wombat/protocol/contracts';
import { type Inventory } from '@wombat/runtime';
import {literalCommand} from '../command.js';
import {documentsFrom,resolveImports} from '../documents.js';
import { collectFiles, scopedPath } from '../workspace-inventory.js';
import { isSafeFile } from '../material-path.js';

type Dependency={path:string;sha256:string|null;required?:boolean;executable?:boolean};
type RevisionFile={path:string;after:string};

// Pin each frozen input in the inventory used by the groups. A later
// read in the same check must not fetch a different copy from disk.
export function revisionView(io:Inventory,project:string,edits:RevisionFile[],guards:Dependency[],signal?:AbortSignal) {
  const files=collectFiles(io,project,signal,new Map(edits.map(edit=>[edit.path,edit.after])));
  for (const guard of guards) {
    const observed=files.reference(guard.path);
    const matches=guard.sha256===null ? observed.state==='missing' :
      observed.fingerprint===guard.sha256 && (guard.executable===undefined ||
        Boolean(io.stat(guard.path).mode&0o111)===guard.executable);
    if (!matches) throw new CoreError('CHANGE_CONFLICT','A revision dependency changed before checking.');
  }
  return files;
}

// The complete revision overlays disk, so two edited files can refer to each other.
export function revisionDependencies(io:Inventory & {layout:import('../workspace-target.js').WorkspaceLayout},project:string,edits:RevisionFile[],explicit:Dependency[]=[]) {
  const overlay=new Map(edits.map(edit=>[edit.path,edit.after]));
  const inventory=collectFiles(io,project,undefined,overlay);
  // Before agent selection these are file guards, not native asset identities.
  const dependents=new Map<string,Set<string>>();
  const blocked:{from:string;path?:string}[]=[];
  const guards=new Map(explicit.filter(g=>!g.required).map(guard=>[guard.path,guard]));
  const relative=(file:string)=>path.relative(project,file).split(path.sep).join('/');
  const documents=new Set(overlay.keys());
  function requireFile(file:string,target:string|undefined) {
    const from=relative(file);
    let name:string|undefined;
    if (target) {
      const candidate=relative(target);
      if (isSafeFile(candidate,io.layout.directories) || io.layout.editEntry(candidate)) name=candidate;
    }
    if (!target || !name) {
      blocked.push({from});
      return;
    }
    const actual=inventory.file(target);
    const state=actual.state==='present'?'present':actual.state==='missing'?'missing':'unknown';
    const markdown=/\.md$/i.test(name);
    const parents=dependents.get(name)??new Set<string>();
    parents.add(from);
    dependents.set(name,parents);
    if (state!=='present') blocked.push({from,path:name});
    if (state==='present' && markdown) documents.add(target);
    if (!overlay.has(target) && state!=='unknown') {
      const sha256=state==='missing'?null:actual.fingerprint!;
      const old=guards.get(target);
      if (old && old.sha256!==sha256) throw new CoreError('CHANGE_CONFLICT','A required file changed.');
      guards.set(target,{path:target,sha256,required:true,executable:state==='present' && !!(io.stat(target).mode&0o111)});
    }
    if (documents.size>40 || guards.size>32) throw new CoreError('RESOURCE_LIMIT','Too many revision dependencies.');
    return actual;
  }
  const roots=edits.map(edit=>inventory.file(edit.path));
  for (const {entries,resolve} of io.layout.imports) {
    const instructions=roots.filter(file=>{
      const name=relative(file.source);
      return entries.includes(io.layout.editEntry(name)??name);
    });
    if (!instructions.length) continue;
    const imports=resolveImports(inventory,project,instructions,resolve);
    for (const {from,observed} of imports.links) {
      if (!observed || observed.state!=='present' && observed.state!=='missing') {
        blocked.push({from:relative(from)});
        continue;
      }
      const source=requireFile(from,observed.source);
      if (source?.text!==undefined && /\.md$/i.test(source.source)) roots.push(source);
    }
  }
  for (const {file,commands} of documentsFrom(inventory,project,roots,(file,dep)=>
      // A session role receives task inputs and generated outputs through delegation.
    // Inline filenames in its instructions are not files beside the role definition.
    dep.required && !(io.layout.sessionRole(relative(file.source)) && file.text?.[dep.link.offset]==='`')
      ?requireFile(file.source,dep.target):undefined)) {
    for (const ref of commands) {
      if (!ref.knownCwd || /[\x00-\x1f`$;&|<>*?{}\\]/.test(ref.command)) continue;
      const {script,pkg}=literalCommand(ref.command);
      if (script || pkg) requireFile(file.source,scopedPath(project,project,script?.[1]??'package.json'));
    }
  }
  const gaps=blocked.map(({from,path})=>{
    const affected=new Set(path ? dependents.get(path) : [from]);
    for (const file of affected) for (const parent of dependents.get(file)??[]) affected.add(parent);
    return {path,affected:[...affected]};
  });
  // Reconstructing required dependencies can insert them in a different
  // order than the explicit guards supplied with an edit.
  return {guards:[...guards.values()].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0),gaps};
}
