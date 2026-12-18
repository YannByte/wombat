import assert from 'node:assert/strict';
import {realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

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
