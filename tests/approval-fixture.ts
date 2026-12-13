import assert from 'node:assert/strict';
import {realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {decideApproval,readApproval} from '@wombat/cli/operations';

export function inFixture<T>(home:string,work:()=>T) {
  // Windows may spell the same temp directory as RUNNER~1 or runneradmin.
  const root=path.dirname(realpathSync.native(home));
  assert.equal(path.dirname(root),realpathSync.native(tmpdir()));
  assert.match(path.basename(root),/^wombat-/);
  assert.equal(path.basename(home),'data');
  const original=process.env.WOMBAT_DATA_HOME;
  process.env.WOMBAT_DATA_HOME=home;
  function restore() {
    if (original===undefined) delete process.env.WOMBAT_DATA_HOME;
    else process.env.WOMBAT_DATA_HOME=original;
  }
  try {
    const output=work();
    if (output instanceof Promise) return output.finally(restore) as T;
    restore();
    return output;
  } catch (error) {
    restore();
    throw error;
  }
}

export function confirmed<T extends {stdout:string;status:number|null}>(home:string,run:()=>T,review=true):T {
  const first=run();
  if (!review||first.status!==0||!first.stdout) return first;
  const reply=JSON.parse(first.stdout);
  if (reply.kind!=='approval') return first;
  approveFixture(home,first.stdout);
  return run();
}

export function approveFixture(home:string,stdout:string) {
  const reply=JSON.parse(stdout);
  assert.equal(reply.status,'waiting',stdout);
  assert.equal(reply.next.operation,'system.approve');
  inFixture(home,()=>{
    const {id,scope,fingerprint}=readApproval(reply.next.continueToken);
    assert.ok(scope.project.startsWith(path.dirname(home)+path.sep));
    decideApproval(id,fingerprint,true);
  });
}
