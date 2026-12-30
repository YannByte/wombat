import assert from 'node:assert/strict';
import test from 'node:test';
import { treeFingerprint } from '@wombat/workspace';

test('tree versions include source roots and permissions, independently of input order',()=>{
  const a={root:'workspace',path:'AGENTS.md',executable:false,sha256:'a'.repeat(64)} as const;
  const b={...a,root:'user'} as const;
  assert.equal(treeFingerprint([a,b]),treeFingerprint([b,a]));
  assert.notEqual(treeFingerprint([a]),treeFingerprint([b]));
  assert.notEqual(treeFingerprint([a]),treeFingerprint([{...a,executable:true}]));
  assert.throws(()=>treeFingerprint([a,{...a,path:'agents.md'}]),/Ambiguous/);
});
