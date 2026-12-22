import {existsSync,lstatSync,readFileSync} from 'node:fs';
import path from 'node:path';
import {CoreError} from '@wombat/runtime/contracts';

export interface ReleaseMetadata {
  format: number;
  version: string;
  source: string;
  sourceSha256: string;
  target: string;
  runtime: {name:string;version:string};
}
export const fault=(reason:string,value?:string)=>new CoreError('UPDATE_'+reason,reason,{value});
export function safeIdentity(value:string) {
  return /^[0-9A-Za-z][0-9A-Za-z._-]{0,127}$/.test(value);
}
export function releaseId(release:ReleaseMetadata){
  return release.version+'-'+release.source.slice(0,12)+'-'+release.sourceSha256.slice(0,12);
}
export function regular(file:string,limit=Infinity) {
  const stat=lstatSync(file,{throwIfNoEntry:false});
  return !!stat?.isFile() && stat.size<=limit;
}
export function readRelease(dir:string):ReleaseMetadata {
  const file=path.join(dir,'release.json');
  if(!lstatSync(dir).isDirectory()||!regular(file,1024*1024)) throw fault('INVALID_ARCHIVE');
  const value=JSON.parse(readFileSync(file,'utf8')) as ReleaseMetadata;
  if(value?.format!==1||typeof value.version!=='string'||!safeIdentity(value.version)||
    !/^[0-9a-f]{40}$/.test(value.source)||!/^[0-9a-f]{64}$/.test(value.sourceSha256)||
    value.runtime?.name!=='node'||typeof value.runtime.version!=='string'||!value.runtime.version||
    !lstatSync(path.join(dir,'lib')).isDirectory()||!regular(path.join(dir,'lib/wombat.js'))) throw fault('INVALID_ARCHIVE');
  return value;
}

// The executable, owner marker and selected version must all agree.
// A caller-supplied directory or a compilation cache cannot authorize an update.
export function installation(entryFile:string) {
  const entry=path.resolve(entryFile), lib=path.dirname(entry),payload=path.dirname(lib);
  const versions=path.dirname(payload),root=path.dirname(versions),currentId=path.basename(payload);
  const marker=path.join(root,'.managed-by-wombat'),pointer=path.join(root,'current.txt');
  if(path.basename(versions)!=='versions'||!safeIdentity(currentId)||entry!==path.join(payload,'lib/wombat.js')||
    !regular(marker,128)||readFileSync(marker,'utf8').trim()!=='managed GitHub installation'||
    ![root,versions,payload,lib].every(dir=>lstatSync(dir).isDirectory())||!regular(pointer,128))
    throw fault('NOT_MANAGED');
  if(readFileSync(pointer,'utf8').trim()!==currentId)throw fault('NOT_CURRENT');
  const release=readRelease(payload);
  if(releaseId(release)!==currentId||release.target!==process.platform+'-'+process.arch)throw fault('INVALID_ARCHIVE');
  return {root,currentId,release};
}

export function managedInstallationRoot(){
  const entry=process.argv[1];
  if(!entry||!existsSync(entry))return;
  try{return installation(entry).root;}catch{return;}
}
