import assert from 'node:assert/strict';
import test from 'node:test';
import {digest} from '@wombat/runtime';
import {commandEvidence} from '../src/services/command-evidence.js';

function observe(command:string,exitCode=0,source=command) {
  const events=commandEvidence([{itemId:'c',phase:'finished',commandSha256:digest(source),exitCode}],
    [{itemId:'c',command,output:'npm test'}]);
  return (name:string)=>events.filter(e=>e.commandSha256===digest(name)).map(e=>e.exitCode);
}

test('shell evidence keeps the original event and only proves known exits',()=>{
  const command="/bin/zsh -lc 'cd app && npm test'";
  const success=observe(command);
  for (const name of [command,'cd app && npm test','cd app','npm test']) assert.deepEqual(success(name),[0]);
  for (const shell of ['npm test || true','npm test | tee log','true || npm test','npm test; echo done',
    'npm test && false || true','npm test\necho done']) assert.deepEqual(observe(shell)('npm test'),[undefined]);
  assert.deepEqual(observe('cd missing && npm test',2)('npm test'),[undefined]);
  assert.deepEqual(observe('echo done; npm test',2)('npm test'),[2]);
  assert.deepEqual(observe('echo "a && b" && npm test')('npm test'),[0]);
  for (const shell of ['echo "x && npm test"','echo npm test','npm test-extra','echo x # x && npm test',
    'exit 0; npm test','echo x \\&\\& npm test',"printf '%s' 'npm test'"]) assert.deepEqual(observe(shell)('npm test'),[]);
  assert.deepEqual(observe(command,0,'unrelated')('npm test'),[]);
});
