import {test} from 'node:test';
import assert from 'node:assert/strict';
import {materialIndex,roleView} from '../src/materials.js';
import {digest} from '../src/services/paths.js';

test('view pins complete content and gives the same fingerprint after remounting',()=>{
  const bytes=Buffer.from('x'.repeat(300000)+'末尾');
  const file={'a1-0.txt':bytes.toString('base64')};
  const index=materialIndex('a1',{documents:['a1-0.txt']});
  const view=roleView(index,file);
  assert.equal(view.sha256,roleView(file,index).sha256);
  assert.deepEqual(view.materials[0],{path:'evidence/a1-0.txt',sha256:digest(bytes),bytes:bytes.length});
  assert.notEqual(view.sha256,roleView(index,{'a1-0.txt':bytes.subarray(0,-1).toString('base64')}).sha256);
  assert.ok(Object.isFrozen(view.files));
});

test('view rejects aliases, arbitrary paths and damaged content without disclosing restricted names',()=>{
  const index=materialIndex('one',{});
  for (const item of ['../hidden','one-index.json','ONE-INDEX.json','a/b-1.txt','a-1.txt/..','input.md']) {
    assert.throws(()=>roleView(index,{[item]:''}),/authorized material set/);
  }
  assert.throws(()=>roleView({'a-1.txt':'broken'}),/authorized material set/);
  assert.throws(()=>materialIndex('../secret',[]),/authorized material set/);
});
