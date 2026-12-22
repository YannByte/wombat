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
        after:{status:'fail',command:'pnpm typecheck',basis:'complete_trace',omitted:true,commands:[]}}]}};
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
