import type {EvaluationFiles} from '../storage.js';
import type {StaticWorkspaceAgent,Agent} from '@wombat/workspace';
import { digest } from '@wombat/runtime';
import path from 'node:path';
import { invalid, replan } from './records.js';

export function overlay(io:EvaluationFiles, surface:StaticWorkspaceAgent,agent:Agent,scope = 'workspace', paths: string[] = []) {
  if (scope === 'workspace' && !paths.length) return [];
  if (scope !== 'workspace+user' || !paths.length || new Set(paths).size !== paths.length) {
    throw invalid('Select explicit personal instruction or Skill files for the overlay.');
  }
  const home = io.userHome();
  return [...paths].sort().map(name => {
    const target=surface.personalTarget(agent,name);
    if (!target) throw invalid('Select a personal file supported by this agent.');
    const text = io.readRegular(path.join(home,name),131072).text;
    return {path:name,target,text,sha256:digest(text)};
  });
}
export const fingerprints = (files:ReturnType<typeof overlay>) => files.map(({path,sha256})=>({path,sha256}));
export function verifiedOverlay(io:EvaluationFiles, surface:StaticWorkspaceAgent,agent:Agent,scope:string|undefined, expected:ReturnType<typeof fingerprints>=[], names=expected.map(f=>f.path)) {
  try {
    const current=overlay(io, surface,agent,scope,names);
    if (current.length===expected.length && current.every((f,i)=>f.path===expected[i].path && f.sha256===expected[i].sha256)) return current;
  } catch { throw replan(); }
  throw replan();
}

// Historical evidence checks need only the exact files admitted at planning.
// New executions still resolve the native layout through verifiedOverlay.
export function verifyRecordedFiles(io:EvaluationFiles,plan:Pick<import('@wombat/protocol/contracts').EvaluationPlan,
    'effectiveScope'|'userFiles'>,requested:string[] = []) {
  const expected=plan.userFiles??[];
  if ((plan.effectiveScope??'workspace')==='workspace' && !expected.length && !requested.length) return;
  const names=[...requested].sort();
  if (plan.effectiveScope!=='workspace+user' || !names.length || names.length!==expected.length ||
      new Set(names).size!==names.length) throw replan();
  try {
    const home=io.userHome();
    for (const [i,name] of names.entries()) {
      if (name!==expected[i].path || !/^\.[a-z0-9_-]+\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+(?:\.[a-z0-9_-]+)*\.md$/i.test(name))
        throw replan();
      const {text}=io.readRegular(path.join(home,name),131072);
      if (digest(text)!==expected[i].sha256) throw replan();
    }
  } catch { throw replan(); }
}
