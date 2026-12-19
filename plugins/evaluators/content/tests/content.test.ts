import assert from 'node:assert/strict';
import test from 'node:test';
import { callPlugin, mount, runRequest } from '@wombat/runtime';
import { contentPlugin } from '../src/index.js';

test('content evaluator mounts independently with structuredCall', async () => {
  await runRequest(undefined, async ctx => {
    await mount(ctx, [callPlugin, contentPlugin]);
    assert.equal(typeof ctx.grade, 'function');
  });
});
