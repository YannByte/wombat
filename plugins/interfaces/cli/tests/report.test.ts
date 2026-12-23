import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inLanguage} from '../src/copy/index.js';
import {offlineReport,reviewLines} from '../src/render/report.js';

test('the offline view is static, scoped and never includes unselected text',()=>{
  const total={paired:5,baseline:5,candidate:2,unknown:0};
  const dirty='<script>fetch("https://example.invalid")</script>';
  const input={id:'r1',revision:'abc',diff:dirty,project:'/private/user/secret',logs:'UNTRUSTED',
    comparison:{recommendation:'keep_original',total,criteria:[{...total,criterion:'typecheck',regressions:[1,3,5]}],
      rounds:[{criterion:'typecheck',round:1,outcome:'regressed',baseline:{trialId:'original'},candidate:{trialId:'candidate'},
        after:{status:'fail',command:'pnpm typecheck',basis:'complete_trace',omitted:true,complete:true,commands:[]}}]}};
  for(const lang of ['zh','en'] as const)inLanguage(lang,()=>{
    const page=offlineReport(input,'project-id');
    assert(page.includes('<html lang="'+lang+'">'));
    assert.match(page,/default-src 'none'/);
    assert.doesNotMatch(page,/UNTRUSTED|<script|https:|private|secret/);
    assert.match(page,/5\/5 → 2\/5/);
    assert.match(page,/href="#proof0"/);
    assert.match(page,/href="#item0"/);
    assert.match(page,/1, 3, 5/);
    assert.match(reviewLines(input,true)[0],/保留原版|Keep the original/);
    assert.match(reviewLines(input,true).join(' '),/pnpm typecheck/);
  });
});

test('trigger evidence separates false positives and never treats them as product quality',()=>{
  const probe={caseId:'short-title',round:1,status:'completed',evaluations:['held-out'],
    stats:[{split:'holdout',side:'candidate',hits:1,misses:0,falseTriggers:1,correctNegatives:1,explicitLoads:0,unconfirmed:2}]};
  const data={comparison:{recommendation:'keep_original',criteria:[],total:{paired:0},probes:[probe]}};
  inLanguage('en',()=>{
    for(const view of [reviewLines(data,true).join(' '),offlineReport(data,'project')]){
      assert.match(view,/False triggers 1\/2/);
      assert.match(view,/quality unassessed/);
      assert.match(view,/held-out/);
      assert.doesNotMatch(view,/0\/0/);
    }
  });
});

test('bilingual report links a regression to a safe edit and keeps missing, failed and incomplete distinct',()=>{
  const total={paired:5,baseline:5,candidate:2,unknown:0};
  const change={file:'AGENTS.md',before:4,after:4,original:'Always run pnpm typecheck.',replacement:'Optionally run pnpm typecheck.'};
  const before={status:'pass',basis:'command',command:'pnpm typecheck',complete:true,commands:[{exitCode:0}]};
  const failed={...before,status:'fail',commands:[{exitCode:1}]};
  const missed={...failed,basis:'complete_trace',omitted:true,commands:[{exitCode:87}]};
  const rounds=[missed,before,failed,before,undefined].map((after,i)=>({
    criterion:'typecheck',caseId:'public-api',round:i+1,outcome:i%2?'preserved':'regressed',
    baseline:{trialId:'trial-a'},candidate:{trialId:'trial-b'},before,after,change:after?change:undefined}));
  const data={comparison:{recommendation:'keep_original',total:{...total,paired:15,baseline:11,candidate:12},missingEvidence:true,
    criteria:[{...total,caseId:'public-api',criterion:'typecheck',regressions:[1,3,5]}],rounds}};
  for(const lang of ['zh','en'] as const)inLanguage(lang,()=>{
    const page=offlineReport(data,'project');
    for(const view of [page,reviewLines(data,true).join(' ')]){
      assert.match(view,/11\/15 → 12\/15/);
      assert.match(view,/↑|↓/);
      assert.match(view,/完整记录中未执行|Absent from the complete trace/);
      assert.match(view,/命令已执行但失败|Command ran and failed/);
      assert.match(view,/退出码 1|Exit code 1/);
      assert.doesNotMatch(view,/退出码 87|Exit code 87/);
      assert(view.includes(change.original)&&view.includes(change.replacement));
      if(lang==='zh')assert.doesNotMatch(view,/\b(regressed|preserved|pass|fail|command|complete_trace)\b/);
    }
    assert.equal(page.split(change.original).length,2,'Each edit is shown once with links to its rounds');
    for(const link of page.matchAll(/href="#([^"]+)"/g))assert(page.includes('id="'+link[1]+'"'));
    assert(page.includes('href="#round0-0"')&&page.includes('href="#edit0-0"'));
    assert(page.includes('<details>'));
  });
});

test('a partial subtotal is never reported as a total or split between versions',()=>{
  const data={attempts:1,usage:{sessions:3,tokens:{total:{sessions:3,observed:2},
    roles:[{role:'executor',sessions:2,observed:2,total:54}]}}};
  inLanguage('en',()=>{
    const page=offlineReport(data,'project');
    assert.match(page,/Total<\/b>Token · Unobserved · Observed 2\/3/);
    assert.match(page,/Execution<\/b>Token · 54/);
    for(const side of ['Baseline','Candidate'])assert(page.includes(side+'</b>Token · Unobserved'));
    assert.match(page,/No independent verification/);
    assert.doesNotMatch(page,/Token · 0/);
  });
});

test('task titles distinguish duplicate cases and the headline explains only proven omissions',()=>{
  const id='f3e8482e-07bd-48c9-b06c-7a05833f6f03';
  const total={paired:5,baseline:5,candidate:2,unknown:0};
  const comparison={recommendation:'keep_original',total,criteria:[id,id.slice(0,-1)+'4'].map((caseId,i)=>({
    ...total,caseId,title:'Public API',criterion:'typecheck',regressions:[1,3,5],omissions:i?[]:[1,3,5]}))};
  const data={comparison,execution:'completed',verdict:'failed'};
  for(const lang of ['zh','en'] as const)inLanguage(lang,()=>{
    const page=offlineReport(data,'project');
    const visible=page.replace(/<details>.*?<\/details>/gs,'');
    assert(page.includes(id));
    for(const view of [visible,reviewLines(data,false).join('\n')]){
      assert(!view.includes(id));
      assert(view.includes('Public API #1')&&view.includes('Public API #2'));
      assert.match(view,/执行状态 · 已完成|Execution · Completed/);
      assert.match(view,/验收结论 · 未通过|Verdict · Not passed/);
      assert.match(view,/第 1、3、5 轮漏跑了 typecheck|skipped typecheck in rounds 1, 3, 5/);
    }
    const interrupted=offlineReport({comparison:{...comparison,criteria:[],recommendation:'need_evidence'},
      execution:'failed',verdict:'inconclusive'},'project');
    assert.match(interrupted,/运行未完成|Execution is incomplete/);
    assert.doesNotMatch(interrupted,/漏跑了|skipped typecheck/);
    assert.match(offlineReport({attempts:1,stage:'failed'},'project'),/改进执行失败|Improvement failed/);
    assert.match(offlineReport({attempts:1,stage:'cancelled'},'project'),/已取消|cancelled/);
  });
});
