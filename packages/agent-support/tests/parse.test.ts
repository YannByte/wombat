import assert from 'node:assert/strict';
import test from 'node:test';
import { parseJsonStrict, parseTomlSafe, parseYamlSafe, utf8ByteLength } from '../src/index.js';

test('generic parsers handle JSON duplicate keys, TOML, YAML dynamic tags', () => {
  assert.equal(utf8ByteLength('中文'), 6);
  assert.deepEqual(parseJsonStrict('{"a":1}'), { ok: true, value: { a: 1 } });
  assert.deepEqual(parseJsonStrict('{"a":1,"a":2}'), { ok: false, reason: 'duplicate_keys' });
  assert.deepEqual(parseJsonStrict('{bad'), { ok: false, reason: 'invalid' });
  const toml = parseTomlSafe('k = "v"');
  assert.equal(toml.ok, true);
  if (toml.ok) assert.deepEqual({ ...(toml.value as Record<string, unknown>) }, { k: 'v' });
  assert.deepEqual(parseTomlSafe('= bad'), { ok: false });
  assert.deepEqual(parseYamlSafe('- !!js "1+1"', { allowJsTag: true }), { ok: true, value: ['1+1'], hasDynamicTag: true });
  assert.deepEqual(parseYamlSafe('- !!js "1+1"'), { ok: false });
});
