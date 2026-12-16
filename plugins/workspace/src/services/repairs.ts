import {recordOperation} from '@wombat/runtime';
import type {proposeChange} from '../domain/change/index.js';

export type Repair = { project: string; path: string; before: string; after: string; goal: string;
  guards: { path: string; sha256: string|null; alternative?:string }[]; checkEvidence: { checkId: string; findingId: string } };

export function registerRepair(propose:(edit:Parameters<typeof proposeChange>[1],op:Parameters<typeof proposeChange>[2])=>ReturnType<typeof proposeChange>,
    repair:Repair,attemptId:string) {
  const {changeId,revision}=propose({...repair,origin:'check'},recordOperation('rules.revision',attemptId,repair));
  return {changeId,revision};
}
