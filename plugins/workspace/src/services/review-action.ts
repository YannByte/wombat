import type {ChangeResult,EvaluationRun} from '@wombat/protocol/contracts';

export function applicationRequest(c:ChangeResult,verification?:EvaluationRun['candidate']) {
  if (c.status!=='proposed' || c.activeRevision!==c.revision || c.origin==='exploration'&&!verification) return;
  return {method:'harness',params:{action:'change_apply',changeId:c.changeId,revision:c.revision,activationVersion:c.activationVersion,verification}} as const;
}
