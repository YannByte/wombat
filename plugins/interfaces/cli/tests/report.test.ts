import {Writable} from 'node:stream';
import {withTerminal} from '../src/session.js';
import {catalogCli} from '../src/commands/catalog-cli.js';
import {renderDiagnosis} from '../src/render/diagnose.js';
import {CoreError,type DiagnosisResult} from '../src/contracts.js';
import type {Operations} from '../src/ports.js';
import {example} from './examples.js';

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inLanguage,t} from '../src/copy/index.js';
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

function checkOffline(page:string){
  assert.match(page,/default-src 'none'/);
  assert.match(page,/Wombat \d+\.\d+\.\d+/);
  assert.match(page,/ UTC/);
  assert.doesNotMatch(page,/<script|<img|<iframe|<form|\s(?:src|onerror)=|PRIVATE|UNSELECTED/);
  for(const match of page.matchAll(/href="([^"]+)"/g)){
    assert.ok(match[1].startsWith('#'));
    assert.ok(page.includes('id="'+match[1].slice(1)+'"'));
  }
}

test('Native compares the same checks by ID, prioritizes the veto and preserves evidence boundaries',()=>{
  const command=(index:number,status:string,evidence='command',gap?:string)=>({
    criterionId:'command-'+index,status,evidence,gap,itemIds:['step-'+index],reason:'PRIVATE'});
  const sample={loaded:true,assignmentVerified:true,complete:true,violations:[],thread:'PRIVATE',events:[{raw:'PRIVATE'}]};
  const task={title:'Fix <script>bad()</script>',output:'quickstart/'+'a'.repeat(220),paired:true,commands:['other','other','default_help'],
    comparisons:['improved','improved','regressed','unconfirmed','preserved'].map((outcome,i)=>({
      outcome,criterionId:'command-'+(i+1),label:['npm test','lint','install.sh -h','build','compile'][i]})),
    baseline:{...sample,checks:[command(1,'fail'),command(2,'fail'),command(3,'pass'),command(4,'pass'),command(5,'pass')],
      trialId:'left',outputSha256:'old-output'},
    candidate:{...sample,checks:[command(5,'pass'),command(3,'fail','complete_trace'),command(4,'unconfirmed','insufficient','EDIT_AFTER_CHECK'),
      command(2,'pass'),command(1,'pass')],trialId:'right',pluginHelp:true,outputSha256:'new-output'}};
  const data={nativeTrial:true,revision:'v2',tasks:[task],taskCount:1,checkCount:5,planned:2,executed:2,
    execution:'completed',recommendation:'keep_original',budget:{sessions:2,maxSessions:2},usage:{total:12},diff:'PRIVATE'};
  for(const lang of ['zh','en'] as const)inLanguage(lang,()=>{
    const page=offlineReport(data,'offline');
    checkOffline(page);
    assert.match(page,/class="duet"/);
    assert.match(page,/&lt;script&gt;bad/);
    assert.match(page,/href="#revision"/);
    assert.match(page,/href="#task0"/);
    for(const view of [page,reviewLines(data,true).join('\n')]){
      assert.match(view,/保留原版|Keep the original/);
      assert.match(view,/退化|Regressed/);
      assert.match(view,/检查后又有修改|later edit/);
      assert.match(view,/--codex -h/);
      assert.match(view,/old-output[\s\S]*new-output/);
      assert.match(view,/step-3/);
      assert.ok(view.indexOf('install.sh -h')<view.indexOf('npm test'));
    }
    const unsupported={...data,recommendation:'need_evidence',tasks:[{...task,paired:false,
      comparisons:task.comparisons.map(c=>({...c,outcome:'unconfirmed'}))}]};
    for(const view of [offlineReport(unsupported,'offline'),reviewLines(unsupported,true).join('\n')]){
      assert.ok(view.includes(t('cli.report.conditionsUnknown')));
      assert.doesNotMatch(view,/退化|Regressed|Improved|建议采用/);
    }
    const old={...data,revision:undefined,recommendation:'need_evidence',tasks:[{...task,
      candidate:undefined,commands:undefined,comparisons:undefined,paired:false}]};
    for(const view of [offlineReport(old,'offline'),reviewLines(old,false).join('\n')]){
      assert.match(view,/无法比较|cannot be compared/);
      assert.match(view,/具体命令|exact command/);
      assert.match(view,/没有该侧|No trial result/);
      assert.doesNotMatch(view,/退化|Regressed|Improved|建议采用/);
    }
  });
});

function diagnosisSample(){
  const data=example('mixed');
  const [left,right]=data.history.tasks;
  right.description='UNSELECTED';
  right.reviewGaps=['UNSELECTED'];
  data.priority={status:'selected',focus:{issueId:'example',kind:'omission',detailId:'d1',step:'step1',
    execution:left.execution,action:'npm test',affected:1,comparable:2,inconclusive:0,verifyFirst:false,
    counterexample:right.execution,source:'AGENTS.md',line:9,version:'snapshot-a',quote:'Run <script>tests()</script>'}};
  data.behavior={completed:2,conclusive:2,unknown:0,omitted:0,corrections:0,recovered:0,
    checks:[{mode:'required',action:'npm test',passed:1,failed:1,unknown:0,example:left.execution,counterexample:right.execution}]};
  const step={id:'step1',action:'read',command:'node --check app.js',locations:[],status:'completed',result:'success',effect:'none',candidates:[]};
  data.details=[{id:'d1',execution:left.execution,source:'selected',version:'v1',outcome:'completed',expectation:'test this module',
    observation:'only checked syntax',evidence:['step1'],recovery:[],gaps:[],responsible:[],counterevidence:[],candidates:[],layers:[],
    test:'verify a fresh checkout',links:[],steps:[step,{...step,id:'s2',command:'UNSELECTED'}]}];
  return data;
}

test('diagnosis keeps scope, gaps, decisions and follow-up aligned with the terminal in both languages',()=>{
  const data=diagnosisSample();
  const snapshot=(diagnosis:DiagnosisResult)=>offlineReport({kind:'diagnosis',diagnosis,id:'D1234567890'},'workspace');
  for(const lang of ['zh','en'] as const)inLanguage(lang,()=>{
    const page=snapshot(data);
    checkOffline(page);
    assert.match(page,/AGENTS.md:9/);
    assert.match(page,/node --check app.js/);
    const verify=t('cli.diagnosis.priority.checkOmission',{action:'npm test'});
    assert.equal(page.split(verify).length,2);
    assert.doesNotMatch(page,/verify a fresh checkout/);
    assert.match(page,/&lt;script&gt;tests/);
    assert.match(page,/href="#sample"/);
    assert.match(page,/未保存工作环境|no environment summary/);
    assert.match(snapshot({...data,details:undefined}),/完整依据|lack full evidence/);
    const partial=example('partial');
    partial.analysis.shortlist={considered:1,candidates:0,picks:[]};
    assert.ok(snapshot(partial).includes(t('cli.diagnosis.shortlist.none')));
    const empty=example('empty');
    empty.history.status='not_requested';
    empty.environment={project:'demo',cwd:'src/hooks',configurationAgents:['codex'],agentVersions:{codex:'1.2.3'},assets:0,
      counts:[],examples:[],gaps:[],excluded:0,truncated:false,omitted:false,reportPath:'PRIVATE'};
    const staticPage=snapshot(empty);
    checkOffline(staticPage);
    assert.match(staticPage,/src\/hooks/);
    assert.ok(staticPage.includes(t('cli.diagnosis.env.none')));
    assert.match(staticPage,/未读历史|No history/i);
    const files=Array.from({length:5},(_,n)=>'.agents/skills/check-'+n+'/SKILL.md');
    empty.environment.assets=5;
    empty.environment.counts=[{kind:'skill',count:5}];
    empty.environment.examples=files.map(path=>({agent:'codex',kind:'skill',id:path,name:path,layer:'workspace',
      activation:'on_demand',availability:'expected',path}));
    const inventory=snapshot(empty);
    checkOffline(inventory);
    assert.ok(files.every(path=>inventory.includes(path)));
    for(const status of ['observed','missing_time','no_tasks','unconfirmed'] as const){
      const follow={revision:'revision-2',status,matched:status==='observed'?2:0,recurred:status==='observed'?1:0,unknown:1};
      data.behavior!.followUp=follow;
      const html=snapshot(data);
      const text=String(renderDiagnosis({...data,details:undefined},false,process.cwd(),'issues'));
      for(const view of [text,html]){
        assert.match(view,/revision-2/);
        assert.ok(view.includes(status==='observed'?t('cli.diagnosis.followUp.observed',follow):t(`cli.diagnosis.followUp.${status}`)));
      }
    }
  });
});

test('report D_REF resolves within the project, reads only the elected issue and keeps a fallback on export denial',async()=>{
  const data=diagnosisSample();
  let saved='',output='';
  const calls:string[]=[];
  const stdout=new Writable({write(chunk,_encoding,done){output+=String(chunk);done();}}) as NodeJS.WriteStream;
  const facts:Partial<Operations['facts']>={digest:()=>'project'};
  const ports:Partial<Operations>={
    projectRoot:p=>p,facts:facts as Operations['facts'],
    references:{remember:()=>{throw Error('unexpected write');},resolve:(project,id)=>{
      if(project!==process.cwd())throw new CoreError('INVALID_DEFINITION','cross-project');
      return {kind:'D',id:data.diagnosisId,checkId:data.checkId,...id.includes(':')?{issueId:'example',position:1}:{}};
    }},
    request:async request=>{
      calls.push(request.action);
      assert.ok(request.action==='diagnosis_issues'||request.action==='diagnosis_show');
      assert.equal(request.project,process.cwd());
      if(request.action==='diagnosis_issues')return {...data,details:undefined};
      assert.equal(request.issueId,'example');
      return data;
    },
    saveSnapshot:(_project,html)=>{saved=html;return 'snapshot.html';}
  };
  let reference='D1234567890';
  const run=(...extra:string[])=>{
    output='';
    return withTerminal({stdin:process.stdin,stdout,stderr:stdout,signal:new AbortController().signal,operations:ports as Operations},
      ()=>catalogCli(['report',reference,'--html','--json',...extra]));
  };
  assert.equal(await run('--project','/another/project'),1);
  assert.equal(await run('--run','foreign'),1);
  reference='D1234567890:1';
  assert.equal(await run(),1);
  reference='D1234567890';
  assert.deepEqual(calls,[]);
  assert.equal(await run(),0,output);
  assert.deepEqual(calls,['diagnosis_issues','diagnosis_show']);
  assert.equal(JSON.parse(output).data.snapshot,'snapshot.html');
  assert.doesNotMatch(output,/UNSELECTED|step1|node --check/);
  checkOffline(saved);
  assert.match(saved,/node --check/);
  data.priority=undefined;
  ports.saveSnapshot=()=>{throw new CoreError('POLICY_DENIED','denied');};
  assert.equal(await run(),1);
  assert.equal(JSON.parse(output).data.code,'POLICY_DENIED');
  assert.match(output,/wombat diagnose issues D1234567890/);
  assert.deepEqual(calls,['diagnosis_issues','diagnosis_show','diagnosis_issues']);
});
