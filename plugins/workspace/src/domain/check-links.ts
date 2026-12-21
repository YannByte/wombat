import path from 'node:path';
import {within} from '@wombat/runtime';
import type {AssetFiles} from './workspace-target.js';
import {isSafeFile} from './material-path.js';

// Only live static inspection has this capability. Revision guards, edits,
// task materials and trial snapshots continue to require physical paths.
export function checkLinks(io:AssetFiles,project:string,extraRoots:string[]) {
  const {directories,editEntry}=io.layout;
  const roots=new Set([path.join(project,'skills'),...extraRoots]);
  const relative=(file:string)=>path.relative(project,file).split(path.sep).join('/');
  const skillRoot=(file:string)=>{
    const key=relative(file);
    return roots.has(file) || directories.some(dir=>key===dir || key.endsWith('/'+dir));
  };
  const permitted=(key:string)=>isSafeFile(key,directories) || !!editEntry(key) || directories.includes(key);
  const allowed=(file:string)=>skillRoot(file)||skillRoot(path.dirname(file))||
    (path.basename(file)==='SKILL.md' && skillRoot(path.dirname(path.dirname(file))))||
    !!editEntry(relative(file));
  const reject=():never=>{throw new Error('Unverified project link.');};
  function locate(name:string) {
    let linkedDirectory:string|undefined;
    const seen=new Set<string>();
    function walk(file:string):string {
      let current=project;
      for (const part of path.relative(project,file).split(path.sep)) {
        if (!part) continue;
        const next=path.join(current,part);
        if (!io.stat(next,{throwIfNoEntry:false})?.isSymbolicLink()) {
          current=next;
          continue;
        }
        if (!io.readLink || !allowed(next) || seen.has(next) || seen.size>=16) return reject();
        seen.add(next);
        const raw=io.readLink(next);
        // Do not normalize away an intermediate link before checking its scope.
        if (raw.split(path.sep).some((part,i,parts)=>part==='..' && i>0 && parts[i-1]!=='..')) return reject();
        const target=path.resolve(current,raw);
        if (!within(project,target) || within(target,next) || !permitted(relative(target))) return reject();
        const physical=walk(target);
        const info=io.stat(physical,{throwIfNoEntry:false});
        if (!info || io.canonical(next)!==physical || within(physical,next)) return reject();
        if (info.isFile() && !(/\.md$/i.test(next) && /\.md$/i.test(physical))) return reject();
        if (info.isDirectory() && !skillRoot(next) && !skillRoot(current)) return reject();
        linkedDirectory=info.isDirectory()?physical:undefined;
        current=physical;
      }
      return current;
    }
    const result=walk(name);
    if (result!==name && !permitted(relative(result))) return reject();
    return {target:result,linkedDirectory};
  }
  return {locate,resolve:(name:string)=>locate(name).target,skillRoot};
}
