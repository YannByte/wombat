import { localStorage } from '@wombat/storage';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, mkdirSync, symlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

test('storage only exposes publication methods assigned to each owner',()=>{
  const {workspace,evaluation,improvement,entry}=localStorage();
  assert.equal(typeof workspace.files.atomicWrite,'function');
  for (const owner of [evaluation,improvement,entry]) {
    for (const method of ['atomicWrite','publishImmutable','writeNewFile','removeFile','removeDirectory'])
      assert.equal(method in owner.files,false);
  }
  assert.equal('publishTrial' in improvement.files,false);
  assert.equal('readRegular' in improvement.files,false);
  assert.equal('handoff' in evaluation.files,false);
  assert.equal('saveReport' in workspace.files,false);
});

test('workspace transactions isolate module records, roll back on failure and reject stale writes',t=>{
  const tmp=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-store-')));
  const project=path.join(tmp,'project');
  mkdirSync(project);
  const home=process.env.WOMBAT_DATA_HOME;
  process.env.WOMBAT_DATA_HOME=path.join(tmp,'data');
  t.after(()=>{
    if (home===undefined) delete process.env.WOMBAT_DATA_HOME;
    else process.env.WOMBAT_DATA_HOME=home;
    rmSync(tmp,{recursive:true,force:true});
  });
  const storage=localStorage();
  const ws=storage.workspace.files.open(project);
  assert.equal(existsSync(path.join(ws.root,'workspace.db')),true);
  storage.workspace(ws,db=>db.save('test','one',{status:'pending'},0));
  assert.equal(storage.evaluation(ws,db=>db.read('test','one')),undefined);
  assert.throws(()=>storage.workspace(ws,db=>{
    db.save('test','one',{},1);
    db.save('test','one',{},1);
  }),/version changed/);
  assert.deepEqual(storage.workspace(ws,db=>db.read('test','one')),{version:1,value:{status:'pending'}});
  storage.workspace(ws,db=>db.save('test','one',{status:'done'},1));
  assert.throws(()=>storage.workspace(ws,db=>db.save('test','one',{},1)),/version changed/);
  assert.throws(()=>storage.workspace({...ws,project:tmp},()=>{}),/damaged/);
  if (process.platform!=='win32') {
    symlinkSync(project,path.join(ws.root,'workspace.db-wal'));
    assert.throws(()=>storage.workspace.files.open(project),/damaged/);
  }
});
