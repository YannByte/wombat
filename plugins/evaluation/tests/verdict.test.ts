import assert from 'node:assert/strict';
import test from 'node:test';
import {appendAttempts,judgeTrial} from '../src/services/verdict.js';
import type {RoleAttempt} from '@wombat/protocol/contracts';
import type {EvaluationClient,EvaluationOptions,ReviewInput,ReviewSample} from '@wombat/evaluation';

type HasNone<T,K extends PropertyKey>=Extract<keyof T,K> extends never?true:false;
const publicSurface:[
  HasNone<EvaluationClient,'service'|'ports'|'role'|'agent'|'execute'|'probe'|'evaluator'|'scorer'|'solver'>,
  HasNone<EvaluationOptions,'execute'|'probe'|'evaluator'|'scorer'|'solver'|'authorize'|'role'|'agent'>,
  HasNone<ReviewSample,'trialId'|'usage'|'trace'|'artifacts'|'threadId'>,
  HasNone<ReviewInput,'plan'|'request'|'project'>,
]=[true,true,true,true];

test('review contracts expose only selected data and reject mismatched verdicts',()=>{
  assert.ok(publicSurface.every(Boolean));
  const criterion={kind:'artifact',id:'delivery',purpose:'improve',path:'summary.txt'} as const;
  const execution={status:'completed',traceComplete:true,commands:[]} as const;
  const artifact={path:criterion.path,status:'new',partial:false} as const;
  const row={criterionId:criterion.id,status:'pass',evidence:'artifact',artifactPath:criterion.path,reason:'Delivered.'} as const;
  const verdict=(id:string,partial:boolean)=>judgeTrial({judge(criteria){
    criteria[0].id='changed';
    return [{...row,criterionId:id}];
  }},[criterion],{...execution,commands:[]},[{...artifact,partial}]);
  assert.deepEqual(verdict(criterion.id,false),[row]);
  assert.equal(criterion.id,'delivery');
  for (const mandatory of [true,false]) {
    const actual=judgeTrial({judge:()=>[{...row,mandatory:!mandatory}]},[{...criterion,mandatory}],
      {...execution,commands:[]},[{...artifact}]);
    assert.equal(actual[0].mandatory!==false,mandatory);
  }
  const archived={...artifact,sha256:'b'.repeat(64),storedPath:'/private/copy'};
  assert.throws(()=>judgeTrial({judge(_rules,_exec,artifacts){
    assert.equal('storedPath' in artifacts[0],false);
    return [row];
  }},[{...criterion,expectedSha256:'a'.repeat(64)}],{...execution,commands:[]},
    [archived]),/selected evidence/);
  assert.throws(()=>verdict('another',false),/selected evidence/);
  assert.throws(()=>verdict(criterion.id,true),/selected evidence/);
});

test('a scorer may append attempts for its own role exactly once',()=>{
  const attempt:RoleAttempt={attemptId:'one',role:'grader',inputSha256:'a'.repeat(64),status:'accepted'};
  const saved=appendAttempts([], [attempt], 'grader');
  assert.throws(()=>appendAttempts(saved,[attempt],'grader'),/selected evidence/);
  assert.throws(()=>appendAttempts([], [attempt],'comparator'),/selected evidence/);
  attempt.attemptId='changed';
  assert.equal(saved[0].attemptId,'one');
});
