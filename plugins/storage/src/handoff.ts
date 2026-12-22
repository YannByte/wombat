import path from 'node:path';
import {digest} from '@wombat/runtime';
import { lstatSync } from 'node:fs';
import { CoreError } from '@wombat/runtime/contracts';
import { privateDirectory, publishImmutable, readRegularBytes } from './files.js';
import { wombatWorkspace } from './workspace.js';

const conflict=()=>new CoreError('CHANGE_CONFLICT','The selected advice request or evidence changed.');

export function handoff(project:string,id:string,input:string,baseline:string,files:Record<string,string>,verify:boolean,contract:string) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw conflict();
  const {root}=wombatWorkspace(project);
  const folder=privateDirectory(path.join(root,'artifacts','snapshots',id));
  const evidence=privateDirectory(path.join(folder,'evidence'));
  const pin=(file:string,bytes:Buffer)=>{
    if (!verify && !lstatSync(file,{throwIfNoEntry:false})) {
      try { publishImmutable(root,file,bytes); }
      catch (error) { if ((error as NodeJS.ErrnoException).code!=='EEXIST') throw error; }
    }
    if (!readRegularBytes(file,bytes.length).bytes.equals(bytes)) throw conflict();
  };
  for (const [name,encoded] of Object.entries(files)) {
    if (!/^[a-z0-9]+-(?:trace\.json|index\.json|[0-9]+\.[a-z0-9]{1,10}(?:\.txt)?)$/i.test(name)) throw conflict();
    pin(path.join(evidence,name),Buffer.from(encoded,'base64'));
  }
  const contractPath=path.join(privateDirectory(path.join(root,'artifacts','snapshots',digest(contract))),'contract.md');
  pin(contractPath,Buffer.from(contract));
  const inputPath=path.join(folder,'input.json');
  pin(inputPath,Buffer.from(input));
  const baselinePath=path.join(folder,'baseline.json');
  pin(baselinePath,Buffer.from(baseline));
  return {inputPath,baselinePath,contractPath};
}
