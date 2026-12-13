import {selectRevision,validationDecision} from '@wombat/improvement';
import type {ExplorationRound} from '@wombat/protocol';
import assert from 'node:assert/strict';
import test from 'node:test';
import {summarizePairs,type Sample} from '@wombat/evaluation';

const first:Sample={caseId:'a',revision:'r',purpose:'improve',repetition:1,repetitions:1,
  threshold:0,metric:'task_pass',before:0,after:1};
test('frozen priorities resolve trade-offs after constraints, independent of completion order',()=>{
  const ref=(id:string)=>({evaluationId:id,runId:id,assessmentId:id,trialId:id});
  const base=ref('base');
  const choice=(id:string,a:number,b:number,observe:number,regression=false):ExplorationRound['candidates'][number]=>{
    const summary=summarizePairs([{...first,after:a},{...first,caseId:'b',after:b},
      {...first,caseId:'format',purpose:'preserve',before:1,after:1,regression},
      {...first,caseId:'optional',purpose:'observe',before:1,after:observe,regression:true}]);
    const reason=validationDecision(summary);
    return {proposalId:id,method:'refine',changeId:id,revision:id,direction:'invariant',parents:[],
      hypothesis:id,evidence:id,scope:id,counterexample:id,eligible:reason==='improved',reason,summary,verification:ref(id)};
  };
  const left=choice('left',1,0.8,0);
  const right=choice('right',0.8,1,1);
  const broken=choice('broken',1,1,1,true);
  const inferior=choice('inferior',0.7,0.7,1);
  assert.equal(broken.reason,'VALIDATION_REGRESSION');
  for (const order of [[left,right,broken],[broken,right,left]]) {
    assert.deepEqual(selectRevision(base,base,order,()=>undefined).selected,base);
    assert.deepEqual(selectRevision(base,ref('right'),order,()=>undefined).selected,ref('right'));
    assert.deepEqual(selectRevision(base,base,order,()=>undefined,['a']).selected,ref('left'));
    assert.deepEqual(selectRevision(base,base,order,()=>undefined,['b']).selected,ref('right'));
  }
  assert.deepEqual(selectRevision(base,ref('left'),[inferior,left],()=>undefined).selected,ref('left'));
  assert.deepEqual(selectRevision(base,ref('inferior'),[inferior,left],()=>undefined).selected,ref('left'));
});
