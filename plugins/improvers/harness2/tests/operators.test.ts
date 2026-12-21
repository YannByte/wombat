import test from 'node:test';
import assert from 'node:assert/strict';
import {proposals} from '../src/attempts.js';
import type {BatchView} from '@wombat/improvement';
import {operators} from '../src/operators.js';

test('operator suggestions respect the explicit paths and leave scoring independent',()=>{
  const only=operators(['AGENTS.md'],['V'],'verification');
  assert.ok(only.selected.some(o=>o.id==='targeted_verification_prompt'));
  assert.ok(only.excluded.some(o=>o.id==='gate'&&o.reason==='scope'));
  const both=operators(['AGENTS.md','scripts/verify.ts'],['V'],'verification');
  assert.deepEqual(both.selected.find(o=>o.id==='gate')?.files,['scripts/verify.ts']);
  assert.equal(operators([],[],undefined).selected.length,0);
});

test('mechanism filtering uses all supported defect classes and preserves exclusions',()=>{
  const paths=['AGENTS.md','verify.sh'];
  const all=operators(paths,[]);
  assert.equal(new Set(all.selected.map(o=>o.id)).size,18);
  for(const item of all.selected){
    assert.ok(item.risk&&item.effect);
    for(const defect of item.classes)assert.ok(operators(paths,[],defect).selected.some(o=>o.id===item.id));
  }
  const parsing=operators(paths,['V'],'parsing');
  assert.ok(parsing.selected.some(o=>o.id==='parser'));
  assert.ok(parsing.excluded.some(o=>o.id==='gate'&&o.reason==='mechanism'));
  assert.ok(operators(['readonly.json'],[]).excluded.every(o=>o.reason==='scope'));
});

test('operator replay binds only changed files to the frozen diagnosis',()=>{
  const issue={id:'issue/run/id',observation:'Verify changes',defect:'verification',program:'v1',flaws:['flaw']};
  const view:BatchView={
    tree:{target:'AGENTS.md',editable:['AGENTS.md','check.sh'],changed:(_,content)=>content!=='same',unchanged:()=>false,
      normalize:content=>({skills:[],files:[{path:'AGENTS.md',content},{path:'check.sh',content:'same'}]})},
    current:'old',original:'old',materials:{},available:[],findings:[issue],failures:[],correction:()=>[],
    task:issue,uncertain:false,criteria:[],content:()=>null,citations:()=>undefined,
  };
  const replay=(operators:string[])=>{
    const [item]=proposals(['invariant'],1,0,()=>['invariant'],{}).prepare(view);
    assert.ok('decode' in item);
    return item.decode({content:'new',operators,hypothesis:'Run all checks',scope:'Entry',counterexample:'No changes',evidence:issue.id});
  };
  assert.equal(replay(['gate']),undefined);
  const choice=replay(['targeted_verification_prompt']);
  assert.equal(choice?.kind,'edit');
  assert.equal(choice?.metadata?.flaws,'flaw');
  assert.equal(choice?.metadata?.diagnosisProgram,'v1');
  assert.deepEqual(replay(['targeted_verification_prompt']),choice);
  assert.equal(replay([])?.metadata?.operators,'independent');
});
