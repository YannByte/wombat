import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import {decodeBlobs,readBlobs} from './read-blobs.ts';

test('batch preserves Git object order and byte boundaries across groups',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'wombat-blobs-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const git=(args:string[],input?:Buffer)=>execFileSync('git',args,{cwd,input,timeout:10000});
  git(['init','--quiet']);
  const bodies=[Buffer.alloc(0),Buffer.from('正文\n'),Buffer.from([0,10,255,10])];
  const ids=bodies.map(input=>git(['hash-object','-w','--stdin'],input).toString().trim());
  const order=Array.from({length:1026},(_,i)=>ids[i%ids.length]);
  const rows=[...readBlobs(cwd,order)];
  assert.deepEqual(rows.map(([id])=>id),order);
  rows.forEach(([,body],i)=>assert.deepEqual(body,bodies[i%bodies.length]));
  assert.throws(()=>[...readBlobs(cwd,[ids[0],'0'.repeat(ids[0].length)])],/Missing/);
});

test('malformed Git replies never count as a completed scan',()=>{
  for(const data of ['x missing\n','y blob 1\na\n','x tree 1\na\n','x blob 4\na\n','x blob 1\na!',
    'x blob 1\na\nextra','x blob -1\n','x blob 33554433\n','x blob 1\n']){
    assert.throws(()=>[...decodeBlobs(Buffer.from(data),['x'])],/Git blob/);
  }
});
