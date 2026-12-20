import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import test from 'node:test';
import {pythonSyntax} from '../src/index.js';

test('Python helpers are parsed without executing the proposed source', () => {
  assert.equal(pythonSyntax('raise RuntimeError("never run")'), true);
  assert.equal(pythonSyntax('if :'), false);
});

test('interpreter failures cannot trigger a proposal repair', t => {
  for (const failure of [
    {status:null, error:Object.assign(new Error(), {code:'ETIMEDOUT'})},
    {status:null, error:Object.assign(new Error(), {code:'ENOENT'})},
    {status:1, stdout:'invalid\n'},
    {status:0, stdout:''},
  ]) {
    t.mock.method(childProcess, 'spawnSync', () => failure, {times:1});
    assert.throws(() => pythonSyntax('# valid'), {code:'CAPABILITY_UNAVAILABLE'});
  }
});
