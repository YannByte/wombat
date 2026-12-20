import type {Evaluator} from '@wombat/evaluation';
import {summarizePairs} from './summary.js';

export const standard:Evaluator={
  task({mode,reuseBaseline,probe,content,blind}) {
    const grade=content && !probe;
    return {
      variants:mode==='baseline'?['baseline']:mode==='candidate'||reuseBaseline?['candidate']:['baseline','candidate'],
      content:grade,blind:blind && !probe && mode==='compare',
      reviewPolicy:{discovery:grade,followup:grade,conflict:grade && mode==='compare'},
    };
  },
  suite({mode,change,model,baselineModel,candidateModel}) {
    return mode==='model_upgrade'
      ?{models:[baselineModel!,candidateModel!],pairing:'model',reduction:'mean'}
      :{models:[model!],pairing:change?'harness':'single',reduction:'mean'};
  },
  case({mode,caseType,repetitions=1,purpose=mode==='harness_pruning'?'preserve':'improve',threshold=0}) {
    return {metric:caseType==='task'?'task_pass':'activation',repetitions,purpose,threshold};
  },
  summarize:summarizePairs,
};
