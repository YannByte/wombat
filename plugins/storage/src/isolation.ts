import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { digest, storageError, within, type Probe } from '@wombat/runtime';
import { locateWorkspace } from './workspace.js';
import { atomicWrite, publishImmutable } from './files.js';

const temporary=(prefix:string)=>realpathSync(mkdtempSync(path.join(realpathSync(tmpdir()),prefix)));
const clear=(dir:string)=>rmSync(dir,{recursive:true,force:true,maxRetries:3});

export const probe:Probe=async work=>{
  const parent=temporary('wombat-evaluation-probe-');
  try {
    const home=path.join(parent,'agent'),workspace=path.join(parent,'workspace');
    mkdirSync(home,{mode:0o700});
    mkdirSync(workspace,{mode:0o700});
    return await work(home,workspace);
  } finally { clear(parent); }
};

export const skillSandbox=()=>{
  const parent=temporary('wombat-skill-eval-');
  let closed=false;
  return {
    side(label:string,files:ReadonlyMap<string,string>) {
      if (closed || !['baseline','candidate'].includes(label)) throw storageError();
      const root=path.join(parent,label,'workspace'),home=path.join(parent,label,'agent');
      mkdirSync(root,{recursive:true,mode:0o700});
      mkdirSync(home,{mode:0o700});
      for (const [relative,text] of files) {
        const file=path.resolve(root,relative);
        if (file===root || !within(root,file) || path.isAbsolute(relative)) throw storageError();
        mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
        writeFileSync(file,text,{mode:0o600,flag:'wx'});
      }
      return {root,home};
    },
    close(){ if (!closed) { clear(parent); closed=true; } },
  };
};

function rootOf(id:string) {
  const ws=locateWorkspace(id);
  if (!ws) throw storageError();
  return ws.root;
}

export function trialSandbox(id:string) {
  const parent=path.join(rootOf(id),'tmp',id);
  return {parent,home:path.join(parent,'agent'),workspace:path.join(parent,'workspace')};
}

export function trialFile(id:string,name?:string) {
  const suffix=name===undefined?'execution.json':digest(name);
  return path.join(rootOf(id),'artifacts','trials',id+'-'+suffix);
}

export function clearTrial(id:string) {
  clear(trialSandbox(id).parent);
}

export function publishTrial(id:string,name:string|undefined,bytes:Uint8Array|string) {
  publishImmutable(rootOf(id),trialFile(id,name),bytes);
}

export function saveSkillReport(id:string,body:string) {
  atomicWrite(path.join(rootOf(id),'reports','skill-'+id+'.json'),body,0o600);
}
