import {digest} from '@wombat/runtime';
import type {ImprovementResult} from '@wombat/protocol/contracts';

type Source=ImprovementResult['source'];
export function explorationId(project:string,source:Source) {
  return digest(JSON.stringify('baseline' in source?[source.baseline.evaluationId,source.baseline.runId]:
    [project,source.checkId,source.findingId]));
}
