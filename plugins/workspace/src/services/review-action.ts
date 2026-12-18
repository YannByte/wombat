import type {ChangeResult,EvaluationRun} from '@wombat/protocol/contracts';

export function canOfferApplication(c:ChangeResult,verification?:EvaluationRun['candidate']) {
  return c.status==='proposed' && c.activeRevision===c.revision && (c.origin!=='exploration'||!!verification);
}
