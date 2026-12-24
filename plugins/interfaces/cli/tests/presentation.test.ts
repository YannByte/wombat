import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Writable} from 'node:stream';
import {parseLanguageArgs} from '../src/locale.js';
import {runCli} from '../src/cli.js';
import {routes,taskValues,catalogCommands} from '../src/commands/routes.js';
import {withTerminal} from '../src/session.js';
import type {Operations} from '../src/ports.js';
import {inLanguage} from '../src/copy/index.js';
import {previewResult} from '../src/render/tasks.js';
import {renderDiagnosis} from '../src/render/diagnose.js';
import {example,scenarios} from './examples.js';

for(const scenario of scenarios)test('presentation preserves diagnosis facts and next steps: '+scenario,async()=>{
  const input=example(scenario);
  const original=structuredClone(input);
  const [zh,en]=await Promise.all((['zh','en'] as const).map(lang=>inLanguage(lang,async()=>{
    await new Promise(resolve=>setImmediate(resolve));
    const report=renderDiagnosis(input,true,process.cwd());
    const text=renderDiagnosis(input,false,process.cwd());
    assert.ok(typeof report!=='string'&&typeof text==='string');
    assert.ok(text.includes(report.summary));
    if(lang==='en')assert.doesNotMatch(text,/\b1 (?:issues|tasks|trials|sessions|retries)\b/);
    if(input.issues.length)assert.match(text,/npm test/);
    return report;
  })));
  assert.notEqual(zh.summary,en.summary);
  assert.deepEqual(zh.data,en.data);
  assert.deepEqual(zh.next,en.next);
  assert.deepEqual(input,original);
});

test('source parameters are not interpreted as templates',()=>{
  const value=example('mixed');
  value.issues[0].verificationAction='test {action} {count}';
  assert.match(String(inLanguage('zh',()=>renderDiagnosis(value,false,process.cwd()))),/test \{action\} \{count\}/);
});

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
  const topics=new Set(['','diagnose','diagnose issues','diagnose draft','diagnose show','diagnose findings','diagnose recheck',
    'view','change','explore','reflection','skill','system','system review','system doctor','system update',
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

test('partial history, mixed recovery and stale drafts keep evidence boundaries clear',()=>{
  const render=(input:ReturnType<typeof example>)=>String(inLanguage('zh',()=>renderDiagnosis(input,false,process.cwd())));
  const partial=example('partial');
  partial.gaps=['MISSING_PARENT','UNRECOGNIZED_CODE'];
  assert.match(render(partial),/待核实[\s\S]*调用失败[\s\S]*缺少上一步[\s\S]*UNRECOGNIZED_CODE/);
  const mixed=example('mixed');
  assert.match(render(mixed),/随后通过 1 个 · 未确认恢复 1 个/);
  mixed.details=[];
  mixed.draft={representative:'demo',materials:[],criteria:[],counterexamples:[],missing:['SOURCE_UNAVAILABLE'],verified:false};
  assert.match(render(mixed),/重新选择记录/);
  assert.doesNotMatch(render(mixed),/wombat (improve|diagnose (show|draft))/);
});

test('an unconfirmed exit stays available without being counted as a confirmed issue',()=>{
  const input=example('unresolved');
  input.issues[0].category='signal';
  input.overview={findings:0,reviews:0,signals:1};
  input.analysis.reviewed=['0'.repeat(64)];
  for(const lang of ['zh','en'] as const)inLanguage(lang,()=>{
    const out=renderDiagnosis(input,true,process.cwd(),'issues');
    assert.ok(typeof out!=='string');
    assert.match(out.summary,lang==='zh'?/其他执行记录 1 条/:/Other execution records 1/);
    assert.equal(out.data.issues.length,1);
    const text=String(renderDiagnosis(input,false,process.cwd(),'issues'));
    assert.match(text,/npm test/);
    assert.doesNotMatch(text,/未请求独立模型分析|No independent model analysis/);
    input.priority={status:'insufficient'};
    const result=String(renderDiagnosis(input,false,process.cwd(),'issues'));
    assert.match(result,/Harness/);
    assert.doesNotMatch(result,/先补全验收说明|Clarify the verification results/);
    input.priority=undefined;
  });
});

test('an off-page priority opens the correct issue without hiding critical risks or losing pagination',()=>{
  const value=example('mixed');
  value.cursor='next';
  value.truncated=true;
  value.additionalCritical=1;
  value.total=4;
  value.priority={status:'selected',focus:{kind:'omission',action:'npm run typecheck',execution:'a'.repeat(64),
    step:'b'.repeat(64),issueId:'offscreen',detailId:'detail',affected:1,comparable:2,inconclusive:1,verifyFirst:true}};
  for(const lang of ['zh','en'] as const)inLanguage(lang,()=>{
    const text=String(renderDiagnosis(value,false,process.cwd(),'',['short','short:1']));
    assert.match(text,/wombat diagnose show demo:offscreen/);
    assert.match(text,/npm run typecheck/);
    assert.match(text,lang==='zh'?/关键|高严重|高风险|高优先级/:/critical|high/i);
    const json=renderDiagnosis(value,true,process.cwd());
    assert.ok(typeof json!=='string');
    assert.match(json.next[0],/show demo:offscreen/);
    assert.ok(json.next.some(cmd=>cmd.includes('--cursor next')));
  });
});

test('static issues explain the rule without translating raw findings or taking action',()=>{
  const input=example('empty');
  input.history.status='not_requested';
  input.total=input.returned=1;
  input.issues=[{...example('mixed').issues[0],verificationAction:undefined,diagnoses:[],findingId:'a',rule:'workflow.entry',
    title:'source {message}',next:['diagnosis_show','improvement_start'],repairable:true}];
  const zh=inLanguage('zh',()=>String(renderDiagnosis(input,false,process.cwd())));
  assert.match(zh,/项目命令与脚本定义[\s\S]*source \{message\}[\s\S]*隔离副本/);
  assert.doesNotMatch(zh,/wombat apply/);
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

test('one primary action in text retains every command and project in JSON',()=>{
  const input=example('mixed');
  const project=process.cwd()+'/project with spaces';
  const text=String(renderDiagnosis(input,false,project));
  const report=renderDiagnosis(input,true,project);
  assert.ok(typeof report!=='string');
  assert.equal(report.next.length,2);
  assert.deepEqual(text.split('\n').filter(line=>line.startsWith('wombat ')),[report.next[0]]);
  assert.ok(report.next[0].includes("--project '"));
  assert.ok(report.next[1].includes('diagnose draft'));
});

test('reports lead with the verification outcome and isolate the requested evidence',async()=>{
  const data={id:'full-id',state:'stopped',reason:'RECHECK_PASSED',diff:'- old\n+ new',
    verification:{kind:'static',status:'passed',recheckId:'proof-id'}};
  const ops={projectRoot:(root:string)=>root,facts:{},
    report:async({id,sections}:{id:string;sections:string[]})=>{
      const {diff,...summary}=data;
      return {label:data.state,data:{...summary,id,attempts:0,...sections.includes('diff')?{diff,changeId:'edit',revision:'rev'}:{}}};
    }} as unknown as Operations;
  for(const lang of ['zh','en']){
    const args=['report','a'.repeat(64),'--lang',lang];
    const output=await invoke([...args,'--diff'],ops);
    assert.match(output,/静态复查 · 通过|Static recheck · Passed/);
    assert.match(output,/\+ new/);
    assert.doesNotMatch(output,/proof-id|full-id|RECHECK_PASSED|已停止|Stopped/);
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

test('diagnosis preview states individual limits in both languages',()=>{
  const budget={sessions:5,maxTurns:6,timeoutMs:90000,maxTokens:85000,taskTokens:13000};
  for(const language of ['en','zh'] as const){
    const data={maxSessions:5,mode:'selective',budget};
    const preview=inLanguage(language,()=>previewResult({kind:'preview',data}));
    assert.doesNotMatch(preview.summary,/object Object|undefined/);
    assert.match(preview.summary,language==='zh'?/先筛选再调查/:/Screen before investigation/);
    for(const limit of Object.values(budget))assert.ok(preview.summary.includes('  '+limit));
    assert.deepEqual(preview.data,{dryRun:true,...data});
  }
});
