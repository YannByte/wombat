import test from 'node:test';
import assert from 'node:assert/strict';
import {checkOperation,scopeProvider,operation} from '../src/operations.js';

test('scope checks actual effects before dispatch',()=>{
  const consumed:boolean[]=[];
  const provide=scopeProvider((scope,id)=>{
    assert.equal(scope.assembly,'frozen');
    consumed.push(true);
    return id??'ok';
  });
  const op=operation('confirm','draft.create','Draft','draft','Result','read','model');
  const authorize=provide(op,'frozen');
  const scope={project:'/test',operation:op.name,details:{}};
  assert.throws(()=>authorize({...scope,effects:[]}));
  assert.throws(()=>authorize({...scope,effects:['write']}));
  assert.throws(()=>authorize({...scope,operation:'other',effects:['read']}));
  assert.deepEqual(consumed,[]);
  authorize({...scope,effects:['read']});
  authorize({...scope,effects:['model']});
  assert.deepEqual(consumed,[true,true]);
});

test('continuation requires an original scope and effects allowed on both operations',()=>{
  const run=operation('confirm','run','Start','run','Result','model','read');
  const resume=operation('confirm','resume','Continue','resume','Result','model','execute');
  const provide=scopeProvider((scope,id)=>{
    assert.equal(scope.operation,'run');
    return id!;
  });
  const authorize=provide(resume,'frozen',{continues:[run]});
  const scope={project:'/test',operation:'run',details:{}};
  assert.throws(()=>authorize({...scope,effects:['model']}));
  assert.throws(()=>authorize({...scope,effects:['read']},'frozen-scope'));
  assert.throws(()=>authorize({...scope,effects:['execute']},'frozen-scope'));
  assert.throws(()=>authorize({...scope,operation:'resume',effects:['model']},'frozen-scope'));
  assert.equal(authorize({...scope,effects:['model']},'frozen-scope'),'frozen-scope');
});

test('resolved effects stay inside the declaration and the current host limits apply to frozen bindings',()=>{
  const op=operation('confirm','task','Task','task','Result','read','model');
  const limits={effects:['read'],models:['fixed'],maxSessions:2};
  checkOperation(limits,{...op,effectsFor:()=>['read']},{},{});
  assert.throws(()=>checkOperation(limits,op,{},{}));
  assert.throws(()=>checkOperation({}, {...op,effectsFor:()=>['asset']},{},{}));
  const authorize=scopeProvider(()=> 'scope',()=>limits)(op,'assembly');
  const scope={operation:op.name,project:'/test',details:{model:'free text'},effects:['model'] as const};
  assert.throws(()=>authorize(scope));
  limits.effects.push('model');
  assert.throws(()=>authorize({...scope,bindings:{models:['other']}}));
  assert.throws(()=>authorize({...scope,bindings:{sessions:3}}));
  assert.equal(authorize({...scope,bindings:{models:['fixed'],sessions:2}}),'scope');
});
