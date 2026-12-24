import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inLanguage} from '../src/copy/index.js';
import {renderDiagnosis} from '../src/render/diagnose.js';
import {example} from './examples.js';

for(const lang of ['zh','en'] as const){
  const zh=lang==='zh';
  test('static overview distinguishes missing, empty and bounded discovery in '+lang,()=>inLanguage(lang,()=>{
    const input=example('empty');
    input.history.status='not_requested';
    const render=()=>String(renderDiagnosis(input,false,process.cwd(),'', ['D0123456789']));
    assert.match(render(),zh?/缺少工作环境概览/:/no environment summary/);
    input.environment={project:'/sample',cwd:'/sample/src',configurationAgents:['codex'],agentVersions:{codex:'demo'},
      assets:0,counts:[],examples:[],gaps:[],omitted:false,excluded:0,truncated:false,reportPath:'/saved/check.json'};
    assert.match(render(),zh?/未发现可见资产/:/No assets were visible/);
    const env=input.environment;
    env.assets=1;
    env.counts.push({kind:'instruction',count:1});
    env.examples.push({agent:'codex',id:'f'.repeat(64),kind:'instruction',layer:'workspace',
      name:'AGENTS.md',path:'AGENTS.md',activation:'always',availability:'expected'});
    env.omitted=true;
    const text=render();
    assert.match(text,/codex demo/);
    assert.match(text,/AGENTS.md/);
    assert.match(text,/\/sample\/src/);
    assert.ok(!text.includes(env.reportPath));
    assert.match(text,/JSON/);
    assert.match(text,zh?/无法证明实际加载/:/cannot confirm loading/);
    assert.match(text,/wombat report D0123456789 --html/);
    assert.doesNotMatch(text,/--history|--model/);
  }));

  test('zero picks preserve independent behavior counts and adoption limits in '+lang,()=>inLanguage(lang,()=>{
    const input=example('partial');
    input.analysis.shortlist={considered:1,candidates:0,picks:[]};
    input.priority={status:'insufficient'};
    input.behavior={completed:1,conclusive:0,unknown:1,checks:[{action:'npm test',mode:'required',passed:0,failed:0,unknown:1}],
      omitted:0,recovered:0,corrections:0,followUp:{revision:'f'.repeat(64),matched:0,unknown:1,recurred:0,status:'unconfirmed'}};
    const render=()=>String(renderDiagnosis(input,false,process.cwd()));
    const text=render();
    assert.match(text,/0\/1/);
    assert.match(text,zh?/缺少最终版本的验证依据/:/lack verification on the final revision/);
    assert.match(text,/npm test/);
    assert.match(text,zh?/本地筛选 1 个任务/:/Tasks considered 1/);
    assert.match(text,zh?/没有任务入选/:/No tasks were shortlisted/);
    assert.match(text,zh?/无法判断是否复发/:/Recurrence is unknown/);
    assert.doesNotMatch(text,zh?/目标检查出现偏差 0/:/Target check deviations 0/);
    input.behavior.followUp={revision:'f'.repeat(64),matched:1,unknown:0,recurred:1,status:'observed'};
    assert.match(render(),zh?/目标检查出现偏差 1/:/Target check deviations 1/);
  }));
}

test('localized recommendations distinguish verification from a confirmed repair',()=>inLanguage('zh',()=>{
  const input=example('mixed');
  for(const kind of ['detour','active_task','inactive_test'] as const){
    input.priority={status:'selected',focus:{kind,action:'npm test',alternative:'pnpm test',execution:'a'.repeat(64),
      step:'b'.repeat(64),issueId:'example',detailId:'detail',affected:2,comparable:2,inconclusive:0,verifyFirst:true,
      quote:'Run npm test.',protect:'FIXED PROTECTION',expectedChange:'FIXED CHANGE',verification:'FIXED VERIFICATION'}};
    const text=String(renderDiagnosis(input,false,process.cwd()));
    assert.match(text,/Run npm test\./);
    assert.match(text,/必须保留/);
    assert.match(text,/预期/);
    assert.doesNotMatch(text,/FIXED|优先修复/);
  }
}));
