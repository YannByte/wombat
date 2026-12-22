import {accessSync,constants,existsSync,statSync} from 'node:fs';
import path from 'node:path';
import {CoreError} from '@wombat/runtime/contracts';
import {installation} from './installation.js';

export interface DoctorFacts {
  installation:'managed'|'unmanaged'|'source'|'invalidRelease';
  path:'pathReady'|'pathMissing'|'pathWrong';
  runtime:string;
  version:string;
}
function commandOnPath(name: string, envPath: string): string | undefined {
  const names = process.platform === 'win32' ? [`${name}.cmd`, `${name}.exe`, name] : [name];
  for (const directory of envPath.split(path.delimiter).filter(Boolean)) for (const candidate of names) {
    const file = path.join(directory, candidate);
    try {
      if (!statSync(file).isFile()) continue;
      if (process.platform !== 'win32') accessSync(file, constants.X_OK);
      return path.resolve(file);
    } catch {
      // Keep searching when a matching file cannot be executed.
    }
  }
  return undefined;
}

export function inspect(entry:string,version:string,envPath:string):DoctorFacts {
  let installed:DoctorFacts['installation']='source';
  let root:string|undefined;
  if(existsSync(path.resolve(path.dirname(entry),'../release.json'))){
    try{
      const result=installation(entry);
      if(result.release.version===version){root=result.root;installed='managed';}
      else installed='unmanaged';
    } catch(error){
      installed=error instanceof CoreError && ['UPDATE_NOT_MANAGED','UPDATE_NOT_CURRENT'].includes(error.code)?'unmanaged':'invalidRelease';
    }
  }
  const located=commandOnPath('wombat',envPath);
  const expected=root&&path.join(path.dirname(path.dirname(root)),'bin',process.platform==='win32'?'wombat.cmd':'wombat');
  const matches=located && (process.platform==='win32'?located.toLowerCase()===expected?.toLowerCase():located===expected);
  return {installation:installed,path:root&&!matches?'pathWrong':located?'pathReady':'pathMissing',version,runtime:process.versions.node};
}
