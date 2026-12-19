import assert from 'node:assert/strict';
import test from 'node:test';
import { mount, runRequest } from '@wombat/runtime';
import { deterministicPlugin } from '../src/index.js';

test('deterministic evaluator runs independently without model providers', async () => {
  await runRequest(undefined, async ctx => {
    await mount(ctx, [deterministicPlugin]);
    const results = ctx.judge(
      [{ id: 'a', purpose: 'improve', kind: 'artifact', path: 'out.txt' }],
      { status: 'completed', traceComplete: true, commands: [] },
      [{ path: 'out.txt', status: 'new', partial: false, sha256: 'abc' }],
    );
    assert.equal(results[0]?.status, 'pass');
  });
});
