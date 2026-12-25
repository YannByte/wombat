import assert from 'node:assert/strict';
import test from 'node:test';
import {trace,hash,type ExecutionTrace} from '../src/domain/trace.js';
import {observe} from '../src/domain/behavior.js';
import {correctionSignals,taskBehavior} from '../src/domain/task-behavior.js';
import type {Observation} from '@wombat/workspace';

const used={asset:'AGENTS.md',role:'used' as const,location:'line 2',version:hash('adopted'),layers:['C']};
const receipt={revision:hash('change'),receiptId:'sample',goal:'Run npm test',status:'applied',
  appliedAt:new Date(100).toISOString(),files:[{path:used.asset,written:true,afterHash:used.version}]};
function task(id:string,exits:number[],options:{goal?:string;start?:number;extra?:Observation[];taskId?:string;trial?:boolean;anchor?:Observation['anchor'];message?:string}={}){
  const events:Observation[]=[];
  if(options.message)events.push({location:'0',phase:'context',text:options.message});
  for(const [i,exit] of exits.entries()){
    const time=(options.start??200)+i*70;
    events.push({location:String(i*2+1),phase:'request',call:String(i),command:'npm test',name:'exec_command',time},
      {location:String(i*2+2),phase:'response',call:String(i),time:time+60,exit,tokens:4,usageRef:'sample',anchor:options.anchor});
  }
  return trace({id,reference:id,version:hash(id),conditions:'codex-A',taskId:options.taskId,trial:options.trial,ended:2000,
    events:[...events,...options.extra??[]],goal:options.goal??receipt.goal,gaps:[],outcome:'completed'});
}
const metrics=(...v:ExecutionTrace[])=>taskBehavior(v,v.flatMap(observe))!;
test('independent task counts separate command observations from conclusive requirements',()=>{
  const failed=task('a',[1,1,1],{taskId:'same'});
  const summary=metrics(failed,task('again',[1],{taskId:'same'}),task('b',[0]),task('c',[0],{goal:'Inspect'}),task('d',[1],{trial:true}));
  assert.deepEqual([summary.completed,summary.conclusive,summary.unknown],[3,2,1]);
  assert.equal(summary.checks.length,1);
  assert.deepEqual(summary.checks[0],{mode:'required',action:'npm test',passed:1,failed:1,unknown:0,example:failed.execution,counterexample:hash('b')});
  assert.equal(taskBehavior([],[]),undefined);
  assert.equal(metrics(task('pass',[0])).durationMs,undefined);
});
test('overlap and repeated token samples are charged once, no credit for a green check before an edit',()=>{
  const summary=metrics(task('a',[1,0]),task('b',[1,1],{start:230}),task('c',[0],{extra:[
    {location:'3',phase:'update',effect:{target:'changed.ts',scope:'project',status:'observed'}}]}));
  assert.equal(summary.durationMs,150);
  assert.equal(summary.tokens,8);
  assert.equal(summary.recovered,1);
  assert.equal(summary.checks[0].unknown,1);
});
test('correction of a prior requirement links to a later command, not mere approval, a new request or quoted text',()=>{
  const correction=task('a',[0],{message:'你又没跑测试。'});
  assert.equal(correctionSignals(correction)[0]?.step,correction.calls.find(c=>c.step.action==='npm test')?.step.id);
  const summary=metrics(correction,...['Please also run npm test','Approved','你没必要跑测试','你没有改错，接下来请跑测试','You did not need to run tests','“你又没跑测试。”','你没有执行类型检查'].map((message,i)=>task('task'+i,[0],{message})));
  assert.equal(summary.corrections,1);
  assert.equal(summary.correctionExample,correction.execution);
});
test('post-adoption counts require a later, matching used version and check, never trials or discovery',()=>{
  const views=[task('bad',[1],{anchor:used}),task('ok',[0],{anchor:used}),task('unseen',[0]),
    task('other',[1],{anchor:{...used,version:hash('other')}}),task('trial',[1],{trial:true,anchor:used}),
    task('before',[1],{anchor:used,start:20}),task('declaration',[1],{anchor:{...used,role:'declared'}})];
  const check=taskBehavior(views,[],receipt)!.followUp!;
  assert.deepEqual([check.matched,check.recurred,check.unknown,check.example],[2,1,4,hash('bad')]);
  assert.equal(taskBehavior([],[],receipt)?.followUp?.status,'no_tasks');
  assert.equal(taskBehavior(views,[],{...receipt,appliedAt:undefined})?.followUp?.status,'missing_time');
  assert.equal(taskBehavior(views,[],{...receipt,goal:'Improve coverage'})?.followUp?.status,'unconfirmed');
  assert.equal(taskBehavior([views[1]],[],receipt)?.followUp?.recurred,0);
  assert.equal(taskBehavior(views,[],{...receipt,status:'undone'})?.followUp?.status,'unconfirmed');
  const other={...views[0],conditions:hash('codex-B'),host:{...views[0].host,conditions:'codex-B'}};
  const mixed=taskBehavior([other,views[1]],[],receipt)?.followUp;
  assert.equal(mixed?.status,'unconfirmed');
  assert.equal(mixed?.matched,0);
});

test('the last rerun after an edit counts even when earlier results fill the requirement links',()=>{
  const edit=(location:string):Observation=>({phase:'update',location,effect:{target:'code',scope:'project',status:'observed'}});
  const exits=Array(17).fill(0);
  const before=task('before',exits,{extra:[edit('32.5')]});
  const after=task('after',exits,{extra:[edit('35')]});
  assert.equal(before.steps.at(-1)?.action,'npm test');
  assert.equal(metrics(before).checks[0].passed,1);
  assert.equal(metrics(after).checks[0].unknown,1);
});

test('native durations without timestamps survive aggregation, missing or conflicting costs stay unknown',()=>{
  const measured=(id:string,durations:(number|undefined)[])=>trace({id,reference:id,version:hash(id),
    goal:'Run npm test',ended:500,outcome:'completed',gaps:[],events:[
      {location:'1',phase:'request',name:'exec_command',call:'a',command:'npm test'},
      ...durations.map((durationMs,i)=>({location:String(i+2),phase:'response' as const,call:'a',exit:1,durationMs}))]});
  const one=measured('single',[55,55]);
  assert.equal(metrics(one).durationMs,55);
  assert.equal(metrics(one,one).durationMs,55);
  assert.equal(metrics(one,task('second',[1])).durationMs,115);
  assert.equal(metrics(one,measured('missing',[undefined])).durationMs,undefined);
  assert.equal(metrics(one,measured('conflicting',[12,13])).durationMs,undefined);
});
