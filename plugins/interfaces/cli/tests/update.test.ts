import assert from 'node:assert/strict';
import test from 'node:test';
import {parseUpdateArgs} from '../src/commands/update-cli.js';
test('update arguments are narrow and deterministic', () => {
  assert.deepEqual(parseUpdateArgs(['--check', '--version', '0.3.0', '--json']), {
    version: '0.3.0',
    check: true,
    json: true,
    help: false,
  });
  for (const args of [['--version'], ['--version', '../bad'], ['--check', '--check'], ['other']])
    assert.throws(() => parseUpdateArgs(args));
});
