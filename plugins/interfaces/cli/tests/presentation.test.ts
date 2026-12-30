import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Writable} from 'node:stream';
import {parseLanguageArgs} from '../src/locale.js';
import {runCli} from '../src/cli.js';
import {routes,taskValues,catalogCommands} from '../src/commands/routes.js';
import {withTerminal} from '../src/session.js';
import type {Operations} from '../src/ports.js';
async function invoke(args:string[],operations:Partial<Operations>={},columns=80){
  let output='';
  const stdout=new Writable({write(chunk,_encoding,done){output+=String(chunk);done();}}) as NodeJS.WriteStream;
  Object.defineProperty(stdout,'columns',{value:columns});
  const exit=await withTerminal({stdin:process.stdin,stdout,stderr:stdout,signal:new AbortController().signal,
    operations:operations as Operations},()=>runCli(args));
  assert.equal(exit,0,args.join(' ')+'\n'+output);
  return output;
}

test('all help topics have local bilingual guidance with identical command identifiers',async()=>{
  const topics=new Set(['',
    'change','explore','reflection','skill','system','system review','system doctor','system update',
    ...Object.keys(taskValues),...Object.keys(catalogCommands),...Object.keys(routes)]);
  for(const topic of topics){
    const args=[...topic?topic.split(' '):[],'--json','--help','--lang'];
    const [zh,en]=await Promise.all(['zh','en'].map(async lang=>JSON.parse(await invoke([...args,lang]))));
    assert.match(zh.help,/\p{Script=Han}/u,topic);
    assert.doesNotMatch(en.help,/\p{Script=Han}/u,topic);
    assert.deepEqual(zh.commands,en.commands,topic);
    assert.equal(zh.command,en.command,topic);
    assert.doesNotMatch(en.help,/\{\w+\}/,topic);
  }
  assert.doesNotMatch(await invoke(['eval','--help']),/wombat undo/);
  assert.match(await invoke(['apply','--help','--lang','zh']),/回执/);
});

test('report display distinguishes a missing pass rate from zero without changing data',async()=>{
  for(const passRate of [null,0]){
    const data={state:'completed',passRate,verdict:'inconclusive',id:'ready'};
    const ops={projectRoot:(root:string)=>root,facts:{},
      report:async()=>({label:{execution:'completed',passRate},data:{
        ...data,execution:'completed',regressions:0,criticalRegressions:0,sessions:0,elapsedMs:null}})} as unknown as Operations;
    for(const lang of ['zh','en']){
      const args=['report','ready','--lang',lang];
      const output=await invoke(args,ops);
      assert.match(output,passRate===null?/无法计算|Unavailable/:/0%/);
      assert.match(output,/ready/);
      assert.match(output,/证据不足|Inconclusive/);
      assert.deepEqual(JSON.parse(await invoke([...args,'--json'],ops)).data,
        {...data,execution:'completed',regressions:0,criticalRegressions:0,sessions:0,elapsedMs:null});
    }
  }
});

test('compact help wraps syntax and keeps unrelated commands out of leaf help',async()=>{
  for(const lang of ['zh','en']){
    const usage=await invoke(['improve','--help','--lang',lang],{},48);
    assert.ok(usage.includes('wombat improve'));
    for(const line of usage.split('\n').filter(line=>line.startsWith('wombat ')||line.startsWith('    ')))
      assert.ok(line.length<=48,line);
    const list=await invoke(['case','list','--help','--lang',lang]);
    assert.match(list,/wombat case list/);
    assert.doesNotMatch(list,/wombat case (save|show)/);
  }
});

test('reports lead with the verification outcome and isolate the requested evidence',async()=>{
  const data={id:'full-id',state:'stopped',reason:'TRIAL_PASSED',diff:'- old\n+ new',
    verification:{kind:'behavioral',status:'passed',reference:{trialId:'proof-id'}}};
  const ops={projectRoot:(root:string)=>root,facts:{},
    report:async({id,sections}:{id:string;sections:string[]})=>{
      const {diff,...summary}=data;
      return {label:data.state,data:{...summary,id,attempts:0,...sections.includes('diff')?{diff,changeId:'edit',revision:'rev'}:{}}};
    }} as unknown as Operations;
  for(const lang of ['zh','en']){
    const args=['report','a'.repeat(64),'--lang',lang];
    const output=await invoke([...args,'--diff'],ops);
    assert.match(output,/任务验证 · 通过|Task verification · Passed/);
    assert.match(output,/\+ new/);
    assert.doesNotMatch(output,/proof-id|full-id|TRIAL_PASSED|已停止|Stopped/);
    assert.match(await invoke([...args,'--evidence'],ops),/proof-id/);
    const {diff,...summary}=data;
    const expected={...summary,id:args[1],attempts:0};
    assert.deepEqual(JSON.parse(await invoke([...args,'--json'],ops)).data,expected);
    assert.deepEqual(JSON.parse(await invoke([...args,'--diff','--json'],ops)).data,
      {...expected,diff,changeId:'edit',revision:'rev'});
  }
});

test('language selection and language errors respect terminal settings without changing arguments',()=>{
  const env={LC_ALL:'zh_CN.UTF-8',LC_MESSAGES:'en_GB',LANG:'zh-Hant'};
  assert.equal(parseLanguageArgs([],env).locale,'zh');
  assert.equal(parseLanguageArgs([],{...env,LC_ALL:''}).locale,'en');
  assert.equal(parseLanguageArgs([],{LANG:'zh-Hant'}).locale,'zh');
  for(const locale of ['C','POSIX','C.UTF-8','en_US.UTF-8'])
    assert.equal(parseLanguageArgs([],{LANG:locale}).locale,'en');
  assert.equal(parseLanguageArgs([],{LANG:'fr_FR'}).locale,'zh');
  const selected={...env,WOMBAT_LANG:'en'};
  assert.equal(parseLanguageArgs([],selected).locale,'en');
  assert.deepEqual(parseLanguageArgs(['--lang=zh','improve','--','--lang','en'],selected),
    {locale:'zh',argv:['improve','--','--lang','en']});
  assert.throws(()=>parseLanguageArgs(['--lang','invalid'],{LANG:'zh',LC_ALL:'C'}),/Select one language/);
  assert.throws(()=>parseLanguageArgs(['--lang','invalid'],{LANG:'en',LC_MESSAGES:'zh_TW'}),/指定一种语言/);
});
