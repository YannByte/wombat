import assert from 'node:assert/strict';
import test from 'node:test';
import {CoreError} from '@wombat/protocol/contracts';
import {executionCandidate} from '../src/services/prerequisite.js';
import {archivedContent} from '../src/services/batch-context.js';

test('proposal history uses the exact archived revision, even with a missing required file',()=>{
  const scope={project:'/project',target:'ENTRY.md'};
  const ref={changeId:'change',revision:'rejected'};
  const archived={...scope,after:'Read [guide](guide.md)',before:null,multiple:false,baseline:undefined,parents:[],phase:undefined,
    guards:[{path:'/project/guide.md',sha256:null,required:true}]};
  const read=(changeId:string,revision:string)=>{
    assert.deepEqual({changeId,revision},ref);
    return archived;
  };
  assert.equal(archivedContent(read,scope,ref),archived.after);
  for (const difference of [{project:'/other'},{target:'other.md'},{multiple:true}])
    assert.throws(()=>archivedContent(()=>({...archived,...difference}),scope,ref),{code:'CHANGE_CONFLICT'});
});

test('missing dependencies exclude only a new draft and never authorize execution or mask drift',()=>{
  const draft={changeId:'change',revision:'draft',eligible:false,reason:'PENDING_EXECUTION'};
  const missing=():never=>{throw new CoreError('CHANGE_UNVERIFIED','Missing dependency');};
  const conflict=():never=>{throw new CoreError('CHANGE_CONFLICT','Changed revision');};
  assert.equal(executionCandidate(missing,draft),undefined);
  assert.equal(draft.reason,'CHANGE_UNVERIFIED');
  assert.equal(draft.eligible,false);
  assert.throws(()=>executionCandidate(missing,{...draft,evaluationId:'frozen'}),{code:'CHANGE_UNVERIFIED'});
  assert.throws(()=>executionCandidate(conflict,draft),{code:'CHANGE_CONFLICT'});
});
