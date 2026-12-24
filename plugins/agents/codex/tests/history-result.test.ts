import test from 'node:test';
import assert from 'node:assert/strict';
import {historyResult} from '../src/history-result.js';

test('decode bounded structured results and retain outer success separately',()=>{
  const message="Cannot find package 'demo-utils' imported from PRIVATE_MARKER";
  const inner={exit_code:1,output:message,duration_ms:12,usage:{id:'u',total_tokens:31}};
  for(const value of [{exitCode:0,result:inner},{success:true,result:JSON.stringify(inner)},
    {isError:false,content:[{type:'text',text:JSON.stringify(inner)}]},'Exit code: 0\nOutput:\n'+JSON.stringify(inner)]){
    const result=historyResult(value);
    assert.equal(result.transport,'success');
    assert.equal(result.exit,1);
    assert.equal(result.diagnostic?.packageName,'demo-utils');
    assert.equal(result.tokens,31);
    assert.equal(result.durationMs,12);
    assert.equal(result.output,typeof value==='string'?value:JSON.stringify(value));
  }
  const old=historyResult('Exit code: 0\r\nWall time: 0.25 seconds\r\nOutput:\r\nexit_code=1\n'+message);
  assert.deepEqual([old.exit,old.durationMs,old.transport],[1,250,'success']);
  assert.equal(historyResult('Chunk ID: abc\nWall time: 0.012s\nProcess exited with code 1\n').durationMs,12);
  assert.equal(historyResult({metadata:{exit_code:1},output:message}).exit,1);
  assert.equal(historyResult('exit_code=1\n'+message).exit,1);
  assert.equal(historyResult({status:'timed_out'}).terminal,'timeout');
  assert.equal(historyResult({status:'cancelled'}).terminal,'cancelled');
});

test('ordinary output, conflicts, malformed inputs and pending responses cannot prove failure',()=>{
  for(const input of ['reading docs exit_code=1','{"exit_code":1','Exit code: ?',{exit_code:1,exitCode:0},
    {exit_code:'1'}, {exit_code:1.5}, {session_id:22}, {exit_code:0,result:[{exit_code:1},{exit_code:0}]},
    JSON.stringify({result:{result:{result:{result:{result:{result:{exit_code:1}}}}}}})]){
    assert.equal(historyResult(input).exit,undefined);
  }
  assert.equal(historyResult({type:'exec_command_end',stdout:'exit_code=1',exit_code:0}).exit,0);
  assert.equal(historyResult({exit_code:0,output:'sample: exit_code=1'}).exit,0);
  assert.equal(historyResult({exit_code:1,output:'Exit code: 0\n'}).exit,1);
  assert.equal(historyResult({exit_code:0,output:{exit_code:1},usage:{total_tokens:300}}).tokens,undefined);
});
