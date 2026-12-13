import test from 'node:test';
import assert from 'node:assert/strict';
import {approvalProvider,operation} from '../src/operations.js';

test('approval checks actual effects before recording any decision',()=>{
  const consumed:boolean[]=[];
  const provide=approvalProvider((scope,id,consume)=>{
    assert.equal(scope.assembly,'frozen');
    consumed.push(consume);
    return id??'ok';
  });
  const op=operation('draft.create','Draft','draft','Result','read','model');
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

test('continuation requires an original approval and effects allowed on both operations',()=>{
  const run=operation('run','Start','run','Result','model','read');
  const resume=operation('resume','Continue','resume','Result','model','execute');
  const provide=approvalProvider((scope,id,consume)=>{
    assert.equal(scope.operation,'run');
    assert.equal(consume,false);
    return id!;
  });
  const authorize=provide(resume,'frozen',{reusable:true,continues:[run]});
  const scope={project:'/test',operation:'run',details:{}};
  assert.throws(()=>authorize({...scope,effects:['model']}));
  assert.throws(()=>authorize({...scope,effects:['read']},'approved'));
  assert.throws(()=>authorize({...scope,effects:['execute']},'approved'));
  assert.throws(()=>authorize({...scope,operation:'resume',effects:['model']},'approved'));
  assert.equal(authorize({...scope,effects:['model']},'approved'),'approved');
});
