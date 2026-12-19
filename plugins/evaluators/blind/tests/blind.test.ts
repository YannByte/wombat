import assert from 'node:assert/strict';
import test from 'node:test';
import { callPlugin, mount, runRequest } from '@wombat/runtime';
import { blindPlugin } from '../src/index.js';

test('blind evaluator mounts independently with structuredCall', async () => {
  await runRequest(undefined, async ctx => {
    await mount(ctx, [callPlugin, blindPlugin]);
    assert.equal(typeof ctx.blindReview, 'function');
    assert.equal(typeof ctx.reviewPool, 'function');
  });
});
