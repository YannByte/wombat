import test from 'node:test';
import assert from 'node:assert/strict';
import type {CheckResult,HarnessAsset} from '../src/contracts.js';
import {environmentSummary} from '../src/domain/environment.js';
import {isCheckResult} from '../src/generated/validate-records.js';

const file='/data/reports/check.json';
function fixture(assets:HarnessAsset[]=[]):CheckResult{
  return {kind:'check',outputVersion:2,project:'/project',cwd:'/project/src',configurationAgents:['codex'],
    agentVersions:{codex:'sample'},capabilities:[],checkId:'snapshot',assemblySha256:'a'.repeat(64),factsSha256:'b'.repeat(64),
    harnesses:[{agent:'codex',surface:'sample',assets,relations:[],gaps:[],fingerprint:'c'.repeat(64)}],
    coverage:{skillRoots:[],readFiles:[],documents:[],excluded:[],limits:[]},truncated:false,findings:[]};
}
const instruction:HarnessAsset={id:'d'.repeat(64),kind:'instruction',name:'AGENTS.md',path:'AGENTS.md',layer:'workspace',
  provider:'codex',activation:'always',availability:'expected',fingerprint:'e'.repeat(64)};

test('environment counts stable identities and keeps a source with a large inventory',()=>{
  const skills=Array.from({length:200},(_,i):HarnessAsset=>({...instruction,id:i.toString(16).padStart(64,'0'),
    kind:'skill',path:'.agents/skills/'+i+'/SKILL.md',activation:'on_demand',name:String(i)}));
  const input=fixture([instruction,instruction,...skills]);
  assert.ok(isCheckResult(input));
  const env=environmentSummary(input,file,true)!;
  assert.equal(env.assets,201);
  assert.deepEqual(env.counts,[{kind:'instruction',count:1},{kind:'skill',count:200}]);
  assert.equal(env.examples.length,8);
  assert.equal(new Set(env.examples.map(e=>e.id)).size,8);
  assert.equal(environmentSummary(fixture([instruction,...skills.slice(0,4)]),file,true)?.examples.length,5);
  assert.deepEqual(env.examples[0],{agent:'codex',id:instruction.id,kind:'instruction',name:'AGENTS.md',
    path:'AGENTS.md',layer:'workspace',activation:'always',availability:'expected',fingerprint:instruction.fingerprint});
  assert.equal(env.omitted,true);
  assert.equal(env.reportPath,file);
  assert.equal(env.truncated,false);
  assert.equal(env.cwd,'/project/src');
  assert.equal(env.agentVersions.codex,'sample');
  assert.ok(Buffer.byteLength(JSON.stringify(env))<4096);
});

test('distinguish empty, incomplete and missing discovery without changing original data',()=>{
  const input=fixture();
  assert.equal(environmentSummary(input,file,false)?.assets,0);
  assert.equal(environmentSummary({...input,harnesses:undefined},file,false),undefined);
  input.truncated=true;
  input.coverage!.excluded.push({path:'outside',reason:'outside'});
  input.coverage!.skillRoots.push({path:'partial',agent:'codex',origin:'agent',status:'partial'});
  input.harnesses![0].gaps.push('restricted');
  const before=structuredClone(input);
  const env=environmentSummary(input,file,false)!;
  assert.deepEqual(env.gaps,['restricted','SKILL_SCOPE_PARTIAL']);
  assert.equal(env.excluded,1);
  assert.equal(env.truncated,true);
  assert.equal(env.omitted,false);
  assert.deepEqual(input,before);
});

test('bound multibyte examples and gaps without presenting partial paths',()=>{
  const input=fixture([{...instruction,id:'f'.repeat(64),path:'我'.repeat(1200)},instruction]);
  input.harnesses![0].gaps.push('缺'.repeat(2000));
  const env=environmentSummary(input,file,true)!;
  assert.ok(Buffer.byteLength(JSON.stringify(env))<4096);
  assert.equal(env.examples[0].path,'AGENTS.md');
  assert.equal(env.assets,2);
  assert.deepEqual(env.gaps,['MORE_GAPS']);
});
