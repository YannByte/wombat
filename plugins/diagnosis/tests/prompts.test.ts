import test from 'node:test';
import assert from 'node:assert/strict';
import {digest} from '@wombat/runtime';
import {harnessFix} from '../src/domain/harnessfix.js';
import {contract,questions,screeningContract,groupingContract} from '../src/domain/prompts.js';
import {semanticContract} from '../src/domain/trace.js';
import {defects} from '../src/domain/attribution.js';

// Compare the cited lines against the upstream revision before refreshing this digest.
test('verbatim instructions from HarnessFix 64796fed146871e3b6f0e4d7b456fdf079409f4f',()=>{
  assert.equal(digest(JSON.stringify(harnessFix)),'b0d6dc2ab120279a6d4bc1cb171f45ea0f754bb6c404c78371a3e91ba86aa792');
  const instructions=[contract,...Object.values(questions),groupingContract].join('\n');
  for(const [key,text] of Object.entries(harnessFix))assert.ok(instructions.includes(text),key);
  assert.deepEqual(harnessFix.defect.split('`')[3].split(' / '),defects);
});

test('workspace diagnosis has a single six-step base and separate evidence questions',()=>{
  assert.deepEqual([...contract.matchAll(/\*\*Step (\d+)\*\*/g)].map(match=>Number(match[1])),[1,2,3,4,5,6]);
  const instructions=JSON.stringify([contract,questions,screeningContract,semanticContract,groupingContract]);
  assert.doesNotMatch(instructions,/250 API calls|Focus for (unresolved|empty_patch)|COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT|DEFAULT_MAX_STEPS_MANAGER/);
  assert.match(contract,/workspace Harness/);
  assert.match(contract,/A declared entry alone proves no defect/);
  assert.match(questions.completion,/An identical read alone is not a defect/);
  assert.equal(digest(instructions),'9fa491fe671be3ddeb6657ace7a5ff44feb7a5cd9955d2adeee5d2278b33475b');
});
