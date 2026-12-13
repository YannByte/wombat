import assert from 'node:assert/strict';
import test from 'node:test';
import { affectedAssets, checkDependencies, resolveHarness, treeFingerprint } from '@wombat/workspace';

test('provider identity, availability, shared files and transitive dependencies are distinct',()=>{
  const graph=resolveHarness('codex','test@1','workspace');
  const base={provider:'monthly',layer:'extension',activation:'on_demand',availability:'expected'} as const;
  const extension=graph.asset({...base,kind:'extension',nativeId:'monthly',name:'Monthly',availability:'blocked'});
  const tool=graph.asset({...base,kind:'tool',nativeId:'sum',name:'sum'});
  const other=graph.asset({...base,provider:'builtin',kind:'tool',nativeId:'sum',name:'sum'});
  assert.notEqual(tool,other);
  const skill=graph.asset({...base,kind:'skill',path:'monthly/SKILL.md',name:'monthly'});
  const hook=graph.asset({...base,kind:'hook',activation:'event',nativeId:'before',name:'before'});
  graph.relate({from:extension,to:tool,kind:'provides',state:'present'});
  graph.relate({from:skill,to:tool,kind:'requires',state:'present'});
  graph.relate({from:tool,to:skill,kind:'requires',state:'present'});
  graph.relate({from:skill,path:'sum.py',kind:'requires',state:'present'});
  graph.relate({from:hook,path:'sum.py',kind:'triggers',state:'present'});
  graph.relate({from:skill,path:'optional.md',kind:'references',state:'missing'});
  const harness=graph.finish();
  assert.deepEqual(new Set(affectedAssets(harness,{path:'sum.py'}).map(a=>a.id)),new Set([tool,skill,hook]));
  assert.deepEqual(new Set(affectedAssets(harness,{id:extension}).map(a=>a.id)),new Set([tool,skill,extension]));
  assert.deepEqual(checkDependencies(harness,[skill]).blocked.map(edge=>edge.kind),['provides']);
  assert.throws(()=>graph.asset({...base,kind:'tool',name:'unstable'}),/stable/);
  assert.throws(()=>graph.asset({...base,kind:'skill',path:'../SKILL.md',name:'outside'}),/path/);
});

test('tree versions include source roots and permissions, independently of input order',()=>{
  const a={root:'workspace',path:'AGENTS.md',executable:false,sha256:'a'.repeat(64)} as const;
  const b={...a,root:'user'} as const;
  assert.equal(treeFingerprint([a,b]),treeFingerprint([b,a]));
  assert.notEqual(treeFingerprint([a]),treeFingerprint([b]));
  assert.notEqual(treeFingerprint([a]),treeFingerprint([{...a,executable:true}]));
  assert.throws(()=>treeFingerprint([a,{...a,path:'agents.md'}]),/Ambiguous/);
});
