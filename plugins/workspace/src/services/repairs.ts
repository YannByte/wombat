import {CoreError} from '@wombat/protocol/contracts';
import type {proposeChange} from '../domain/change/index.js';

export type Repair = { project: string; path: string; before: string; after: string; goal: string;
  guards: { path: string; sha256: string }[]; checkEvidence: { checkId: string; findingId: string } };

export function registerRepairs(propose:(edit:Parameters<typeof proposeChange>[1])=>ReturnType<typeof proposeChange>,
    repairs:readonly Repair[]) {
  return repairs.map(repair=>{
    const {findingId}=repair.checkEvidence;
    try {
      const {changeId,revision}=propose({...repair,origin:'check'});
      return {findingId,changeId,revision};
    } catch (error) {
      if (!(error instanceof CoreError) || !['WORKSPACE_CONFLICT','CHANGE_CONFLICT','WORKSPACE_BUSY','RESOURCE_LIMIT'].includes(error.code)) throw error;
      return {findingId,failure:error.code==='RESOURCE_LIMIT'?' The repair record exceeds its storage limit.':
        ' The workspace changed before a repair could be saved.'};
    }
  });
}
