import assert from 'node:assert/strict';
import {test} from 'node:test';
import {solve} from '../src/solve.js';

test('submit the frozen task once and propagate the native outcome',async()=>{
  const sent:string[]=[];
  const observation={status:'interrupted' as const,reason:'cancelled'};
  assert.equal(await solve(' task ',{async send(text){sent.push(text);return observation;}}),observation);
  assert.deepEqual(sent,[' task ']);
});
