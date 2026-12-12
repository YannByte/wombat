import { homedir } from 'node:os';
import path from 'node:path';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { digest, readRegular } from '../../infra/workspace-files.js';
import { invalid,replan } from './records.js';

export function overlay(scope = 'workspace', paths: string[] = []) {
  if (scope === 'workspace' && !paths.length) return [];
  if (scope !== 'workspace+user' || !paths.length || new Set(paths).size !== paths.length) {
    throw invalid('Select explicit personal instruction or Skill files for the overlay.');
  }
  const home = realpathSync(homedir());
  return [...paths].sort().map(name => {
    if (!/^\.codex\/(?:AGENTS(?:\.override)?\.md|skills\/[a-z0-9-]{1,64}\/SKILL\.md)$/.test(name)) {
      throw invalid('Only native Codex instructions and single-file Skills can be mounted.');
    }
    const text = readRegular(path.join(home,name),131072).text;
    return {path:name,text,sha256:digest(text)};
  });
}
export const fingerprints = (files:ReturnType<typeof overlay>) => files.map(({path,sha256})=>({path,sha256}));
export function verifiedOverlay(scope:string|undefined, expected:ReturnType<typeof fingerprints>=[], names=expected.map(f=>f.path)) {
  try {
    const current=overlay(scope,names);
    if (current.length===expected.length && current.every((f,i)=>f.path===expected[i].path && f.sha256===expected[i].sha256)) return current;
  } catch { throw replan(); }
  throw replan();
}
export function mountOverlay(home:string, files:ReturnType<typeof overlay>) {
  for (const file of files) {
    const dest = path.join(home,file.path.slice('.codex/'.length));
    mkdirSync(path.dirname(dest),{recursive:true,mode:0o700});
    writeFileSync(dest,file.text,{flag:'wx',mode:0o400});
  }
}
