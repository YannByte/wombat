import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { applyPatch } from 'diff';
import * as fc from 'fast-check';
import { revisionEdits, changedLines } from '../src/domain/edits.js';
import { literalCommand } from '../src/domain/command.js';

const read = (name: string) => readFileSync(new URL('../../../' + name, import.meta.url), 'utf8');
const scripts = Object.values(JSON.parse(read('package.json')).scripts as Record<string, string>);

test('only literal package commands in the current directory bind the manifest', () => {
  for (const base of ['npm run test:unit', 'pnpm run test:unit', 'corepack pnpm run test:unit']) {
    for (const suffix of ['', ' -- --scope all', ' -- --name "two words"', ' --label="two words"', " -- 'one file'"]) {
      assert.ok(literalCommand(base + suffix).pkg, base + suffix);
    }
    for (const suffix of [' &',' | cat',' && echo done',' >log',' <<< "text"',' --dir=other',
      ' -Cother',' --prefix other',' "--cwd=other"', ' --cwd="other dir"',' ; result=$?', ' "$scope"', ' $(echo x)',
      ' "unfinished', ' # comment', ' *.js', ' (other)', 'x'.repeat(16384)]) {
      assert.ok(!literalCommand(base + suffix).pkg, base + suffix);
    }
    fc.assert(fc.property(fc.constantFrom(' && ', ' || ', '; ', '\n', ' | '),
      fc.constantFrom(...scripts), (op, other) => !literalCommand(base + op + other).pkg));
  }
  for (const text of ['pnpm run "$name"', 'pnpm run test:*', 'pnpm run $name', 'echo "npm run test"'])
    assert.ok(!literalCommand(text).pkg, text);
});

test('edits on repository instruction lines round-trip and keep review and prompt counts aligned', () => {
  const lines = read('AGENTS.md').trimEnd().split(/\r?\n/);
  const indexes = lines.map((_, i) => i);
  const subset = fc.subarray(indexes);
  fc.assert(
    fc.property(subset, subset, fc.boolean(), fc.boolean(), (a, b, crlf, final) => {
      const newline = crlf ? '\r\n' : '\n';
      const document = (ids: number[]) =>
        ids.map((i) => lines[i]).join(newline) + (final && ids.length ? newline : '');
      const before = document(a),
        after = document(b);
      const { diff, edits } = revisionEdits('AGENTS.md', { before, after });
      assert.equal(applyPatch(before, diff), after);
      const totals = changedLines(before, after);
      assert.equal(
        totals.removed,
        edits.reduce((n, e) => n + e.before.length, 0),
      );
      assert.equal(
        totals.added,
        edits.reduce((n, e) => n + e.after.length, 0),
      );
      const count = (s: string) => (s ? s.split('\n').length - Number(s.endsWith('\n')) : 0);
      assert.equal(totals.added - totals.removed, count(after) - count(before));
    }),
    { seed: 12326, numRuns: 500 },
  );
});
