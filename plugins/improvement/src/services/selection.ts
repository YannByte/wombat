import {originals,revisions} from './batch-context.js';
import {CoreError,type ExplorationResult,type DeliverySelection} from '@wombat/protocol/contracts';
import {fingerprint} from '@wombat/runtime';
import type {EvaluationEvidence} from '../service.js';

type Comparison=ReturnType<EvaluationEvidence['readDeliveryComparison']>;
type Trial=DeliverySelection['pool'][number];
export const trialRef=({evaluationId,runId,trialId}:Trial)=>({evaluationId,runId,trialId});
export function sameTrial(a:Trial|undefined,b:Trial) {
  return !!a && a.evaluationId===b.evaluationId && a.runId===b.runId && a.trialId===b.trialId;
}

export function selectDelivery(report:ExplorationResult,comparison:Comparison,evaluation:EvaluationEvidence):DeliverySelection {
  const {comparisonId,pool,excluded,attempts,preferred}=comparison;
  const selected=pool.length<2?pool[0]:preferred;
  const candidates=report.batches.flatMap(round=>revisions(round));
  const match=selected && candidates.find(c=>sameTrial(c.probe,selected));
  const retained=selected && report.batches.some(r=>originals(r).some(d=>sameTrial(d.control?.trial,selected)));
  if (selected && (!pool.some(t=>sameTrial(t,selected)) || !match && !retained))
    throw new CoreError('CHANGE_UNVERIFIED','No committed attempt matches this comparison.');
  const revision=match && {changeId:match.changeId,revision:match.revision};
  const reason=comparison.reason??(selected?'ONLY_DELIVERY':'NO_DELIVERY');
  const artifacts=selected?evaluation.probeEvidence(selected,report.baseline).trial.artifacts
    .filter(a=>!a.partial && (a.status==='new'||a.status==='changed')):[];
  const result={artifacts,comparisonId,pool,excluded,attempts,selected,revision,reason};
  return {...result,seal:fingerprint(result)};
}
