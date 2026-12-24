import assert from 'node:assert/strict';
import test from 'node:test';
import type {Observation} from '@wombat/workspace';
import {digest} from '@wombat/runtime';
import {hash,trace,type ExecutionTrace} from '../src/domain/trace.js';
import {observe} from '../src/domain/behavior.js';
import {shortlist} from '../src/domain/shortlist.js';

const snapshot={project:'/p',partial:false,sources:['a','b','c','d'].map(name=>({
  source:name+'.ts',text:'execute()',kind:'workflow' as const,version:digest('execute()'),entries:[name]}))};
function sample(id:string,name:string,exits:number[],ended=50){
  const events:Observation[]=exits.flatMap((exit,i)=>[
    {location:String(i*2+1),phase:'request',call:String(i),command:'pnpm '+name,directory:'/p',name:'exec_command'},
    {location:String(i*2+2),phase:'result',call:String(i),exit}]);
  return trace({id,version:hash(id),reference:id,goal:'Prepare artifacts',events,gaps:[],outcome:'completed',ended});
}
const choose=(...v:ExecutionTrace[])=>shortlist(v,v.map(observe),snapshot);

test('selection compares the entire window, deduplicates tasks and diversifies entry points',()=>{
  const recent=sample('recent','a',[1,1,0],500);
  const same=sample('same','b',[1,1,0],400);
  same.task=recent.task;
  const older=sample('old','a',[1,1,0]);
  const different=sample('other','b',[1,1,0],300);
  const tail=sample('tail','c',[1]);
  tail.outcome='aborted';
  const batch=[recent,same,older,different,...Array.from({length:60},(_,i)=>sample('ok'+i,'a',[0])),tail];
  const result=choose(...batch);
  assert.deepEqual(result,choose(...batch.reverse()));
  assert.equal(result.considered,64);
  assert.equal(result.candidates,4);
  assert.deepEqual(result.picks.map(p=>p.execution),[tail.execution,recent.execution,different.execution]);
  assert.equal(result.picks[1].tasks,2);
});
test('no quota filling from ordinary retry, trials, unlinked commands or gaps',()=>{
  const trial=sample('trial','b',[1,1]);trial.trial=true;
  const incomplete=sample('excerpt','c',[1,1]);incomplete.ended=undefined;
  const ambiguous=sample('ambiguous','a',[1,1]);ambiguous.gaps.push('DIRECTORY_UNCONFIRMED');
  assert.deepEqual(choose(trial,incomplete,ambiguous,sample('retry','b',[1,0]),sample('other','outside',[1,1]),
    sample('alone','d',[1])).picks,[]);
  const v=sample('single','a',[1]);
  const second=sample('second','a',[1]);
  assert.equal(choose(v,second).picks[0].reason,'recurring');
  second.task=v.task;
  assert.deepEqual(choose(v,second).picks,[]);
});
