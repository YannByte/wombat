import assert from 'node:assert/strict';
import test from 'node:test';
import {digest} from '@wombat/runtime';
import type {Observation} from '@wombat/workspace';
import {trace,hash} from '../src/domain/trace.js';
import {observe} from '../src/domain/behavior.js';
import {consolidate} from '../src/domain/consolidate.js';
import {investigation} from '../src/domain/inquiry.js';
import {shortlist} from '../src/domain/shortlist.js';
import {proposal} from '../src/domain/explore.js';

const summary='Error: Stopped at corepack pnpm run audit; completed: corepack pnpm run bundle, corepack pnpm run smoke';
const command='(corepack pnpm old:gate -- --scope all) > run.log 2>&1; result=$?; tail run.log; exit $result';
function sample(id:string,cmd=command,output=summary,exit=1,directory='/p',extra:Observation[]=[]){
  return trace({id,reference:id,version:hash(id),goal:'Check the release',ended:100,outcome:'completed',gaps:[],events:[
    {location:'1',phase:'request',name:'exec_command',call:'a',command:cmd,directory},
    {location:'2',phase:'result',call:'a',output,exit,durationMs:42000},...extra]});
}
function workflow(source:string,text:string,entries:string[]){
  return {source,text,version:digest(text),kind:'workflow' as const,entries};
}
const runner=workflow('pipeline.js',"const jobs = ['bundle', 'scan', 'smoke', 'audit'];",['gate']);
const snapshot={project:'/p',partial:false,sources:[runner]};

test('a real runner error prefix and a parenthesized invocation retain the reported stage order',()=>{
  const a=sample('a'),b=sample('b','pnpm old:gate > other.log; tail other.log',summary,0);
  const inputs=[a,b],local=inputs.map(observe);
  assert.deepEqual(inputs.map(v=>v.steps[0].result),['failure','success']);
  assert.equal(local[1].length,1);
  for(const [i,v] of inputs.entries()){
    assert.match(local[i][0].observation,/audit.*bundle.*smoke/);
    assert.deepEqual(local[i][0].responsible,[]);
    const pack=investigation(v,undefined,snapshot);
    assert.equal(pack.data.harness[0]?.source,runner.source);
    assert.deepEqual(pack.data.harness[0]?.steps,[v.steps[0].id]);
    assert.match(JSON.stringify(pack.data.steps),/audit/);
  }
  const [issue]=consolidate('trial',[],inputs,local.flat());
  assert.equal(issue.affected,2);
  assert.equal(issue.durationMs,84000);
  assert.equal(issue.recovered,0);
  assert.doesNotMatch(issue.title,/command failed/);
  assert.equal(issue.flaws.length,0);
  const picks=shortlist(inputs,local,snapshot).picks;
  assert.equal(picks[0]?.source,runner.source);
  assert.equal(picks[0]?.tasks,2);
});

test('a separate directory retains its log but never links the current project by name alone',()=>{
  const v=sample('copy','pnpm install && pnpm old:gate; tail log',summary,0,'/copy');
  assert.match(observe(v)[0]?.observation??'',/audit/);
  assert.equal(investigation(v,undefined,snapshot).data.harness.length,0);
});

test('no stop inferred from a log reader, duplicated summary, unpaired call, or mixed runner names',()=>{
  for(const v of [sample('read','tail run.log',summary,0),sample('echo','echo "pnpm old:gate"',summary,0),
    sample('duplicate',command,summary+'\n'+summary,0),sample('mixed',command,summary.replace('pnpm run bundle','npm run bundle'),0),
    sample('conflict',command,summary,0,'/p',[{location:'3',phase:'response',call:'a',exit:1}])]){
    assert.deepEqual(observe(v),[]);
  }
});

test('a wrapper with a repeated stop does not prove recovery, a clean rerun can recover',()=>{
  function retry(output:string){
    return sample('retry',command,summary,1,'/p',[
      {location:'3',phase:'request',call:'b',name:'exec_command',command,directory:'/p'},
      {location:'4',phase:'result',call:'b',exit:0,output}]);
  }
  assert.equal(observe(retry(summary))[0].recovery.length,0);
  assert.equal(observe(retry('all checks completed'))[0].recovery.length,1);
});

test('keep the summary in bounded long logs, reject changed or ambiguous plan links',()=>{
  const noise='ok 1 - handles EPERM\n'.repeat(9000);
  const v=sample('large',command,noise+summary+'\n'+'ok\n'.repeat(4000));
  const pack=investigation(v,undefined,snapshot);
  assert.match(observe(v)[0].observation,/audit/);
  assert.ok(pack.blocks.get(v.steps[0].id)?.includes(summary));
  const changed=workflow('different.ts',"const steps = ['audit', 'bundle', 'smoke'];",['other']);
  const duplicate=workflow('other.ts',runner.text,['other']);
  for(const sources of [[changed],[runner,duplicate]])
    assert.equal(investigation(v,undefined,{...snapshot,sources}).data.harness.length,0);
});

test('a failed child never implicates a passing sibling, including when privacy excludes the failed file',()=>{
  const output='> node a.js\nPassed\n> node b.js\nError: EISDIR: directory, read\n    at file:///copy/b.js:8:3';
  const views=['first','second'].map(id=>sample(id,'pnpm batch',output));
  const a=workflow('a.js','checkTranslations();',['batch']);
  const b=workflow('b.js','readFileSync(input);',['batch']);
  for(const sources of [[a,b],[a]]){
    const files={...snapshot,sources};
    const picks=shortlist(views,views.map(observe),files).picks;
    assert.equal(picks[0]?.source,sources.length===2?'b.js':undefined);
    const pack=investigation(views[0],undefined,files);
    const step=views[0].steps[0].id;
    assert.match(observe(views[0])[0].observation,/EISDIR/);
    const sibling=pack.data.harness.find(f=>f.source==='a.js');
    if(sibling)assert.equal(proposal({step,asset:sibling.sections[0].id,line:1,quote:a.text,
      change:'Change this check',protect:'Keep coverage'},pack.inspection,[step]),undefined);
  }
});

test('interleaved stderr can precede the child banner, an uncorroborated frame cannot identify the child',()=>{
  const fault='Error: EISDIR: directory, read\n    at file:///copy/b.js:8:3';
  const banners='> node a.js\nPassed\n> node b.js';
  const v=sample('streams','pnpm batch',fault+'\n'+summary+'\n'+banners);
  assert.deepEqual(v.calls[0].scriptError,{source:'b.js',code:'EISDIR'});
  for(const output of [fault,banners,fault+'\n> node a.js',fault+'\n'+banners+'\n'+fault])
    assert.equal(sample('unknown','pnpm batch',output).calls[0].scriptError,undefined);
});

test('multiple workflows do not assign the first alphabetical file as the failed script',()=>{
  const sources=['a.js','z.js'].map(name=>workflow(name,'run();',['batch']));
  const views=['one','two'].map(id=>sample(id,'pnpm batch','exit 1'));
  const chosen=shortlist(views,views.map(observe),{...snapshot,sources});
  assert.equal(chosen.picks[0]?.source,undefined);
  assert.equal(chosen.picks[0]?.tasks,2);
});

test('an internal stop cannot fulfill a required check or clear an earlier obstruction',()=>{
  const v=trace({id:'required',reference:'required',version:hash('check'),goal:'Run pnpm test',ended:100,outcome:'completed',gaps:[],events:[
    {location:'1',phase:'request',name:'exec_command',call:'a',command:'pnpm test',directory:'/p'},
    {location:'2',phase:'result',call:'a',output:summary,exit:0}]});
  assert.equal(v.requirements[0].status,'unknown');
  assert.equal(v.steps[0].result,'success');
  assert.equal(observe(v)[0].responsible.length,0);
});

test('a quoted example, a nested message and an acknowledgement are not runner results',()=>{
  assert.deepEqual(observe(sample('quoted','echo "example; pnpm batch"',summary,0)),[]);
  for(const flags of [{nested:true},{acknowledgement:true}]){
    const v=trace({id:'ignored',reference:'ignored',version:hash('ignored'),goal:'Check',ended:100,outcome:'completed',gaps:[],events:[
      {location:'1',phase:'request',name:'exec_command',call:'a',command:'pnpm batch',directory:'/p'},
      {location:'2',phase:'result',call:'a',output:summary,exit:0,...flags}]});
    assert.deepEqual(observe(v),[]);
  }
});

test('a here-document is data, a later invocation in another directory retains history only',()=>{
  const setup="python3 - <<'END'\npnpm batch\nEND\n";
  const fault='> node b.js\nError: EISDIR: directory, read\n    at file:///copy/b.js:8:3';
  const files={...snapshot,sources:[workflow('b.js','readFileSync(input);',['batch'])]};
  assert.equal(sample('example',setup+'tail log',fault).calls[0].scriptError,undefined);
  const v=sample('batch',setup+'cd /copy; pnpm batch',fault);
  assert.equal(v.calls[0].scriptError?.code,'EISDIR');
  assert.equal(investigation(v,undefined,files).data.harness.length,0);
  assert.equal(investigation(sample('example',setup+'tail log',fault),undefined,files).data.harness.length,0);
});

test('printed results from a different package manager or an install do not establish a stop',()=>{
  for(const cmd of ['npm run batch','pnpm install; tail old.log','echo "example; pnpm batch --all"']){
    assert.equal(sample('other',cmd,summary,0).calls[0].progress,undefined);
  }
});

test('a stage stop in a compound command cannot be assigned to an earlier preparation script',()=>{
  const files={...snapshot,sources:[workflow('prepare.js','prepare();',['setup'])]};
  const stop='Error: Stopped at pnpm run lint; completed: none';
  const v=sample('prepare','(pnpm setup && pnpm old:gate)',stop);
  assert.equal(v.calls[0].progress?.stopped,'lint');
  assert.equal(investigation(v,undefined,files).data.harness.length,0);
});

test('different command chains sharing a setup step are not repeated failures of that step',()=>{
  const files={...snapshot,sources:[workflow('prepare.js','prepare();',['setup'])]};
  const views=['one','two','three'].map(id=>sample(id,'pnpm setup && node '+(id==='three'?'x':'y')+'.js','exit 1'));
  const [pick]=shortlist(views,views.map(observe),files).picks;
  assert.equal(pick.tasks,2);
  assert.equal(pick.source,undefined);
  const different=views.slice(1);
  assert.deepEqual(shortlist(different,different.map(observe),files).picks,[]);
});
