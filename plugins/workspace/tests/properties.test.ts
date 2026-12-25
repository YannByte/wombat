import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { applyPatch } from 'diff';
import * as fc from 'fast-check';
import { revisionEdits, changedLines } from '../src/domain/edits.js';
import { shellInvocations, packageEntry } from '../src/domain/shell.js';

const read = (name: string) => readFileSync(new URL('../../../' + name, import.meta.url), 'utf8');
const scripts = Object.values(JSON.parse(read('package.json')).scripts as Record<string, string>);

// The repository scripts are plain argv lists joined by &&. Keep the expected
// calls independent of the production grammar and reject changes to this premise.
test('Bash command boundaries, operators and quoted data across repository scripts', () => {
  const cases = scripts.map((text) => {
    const calls = text.split(' && ').map((part) => {
      assert.match(part, /^[\w./*:=@-]+(?: [\w./*:=@-]+)*$/);
      return part.split(' ')[0];
    });
    return { text, calls };
  });
  function check(text: string, expected: string[], ops?: (string | undefined)[]) {
    const view = shellInvocations(text);
    assert.deepEqual(
      view?.commands.map((c) => c.executable),
      expected,
      text,
    );
    if (ops)
      assert.deepEqual(
        view?.commands.map((c) => c.operator),
        ops,
        text,
      );
    if (expected.length !== 1) assert.equal(packageEntry(text), undefined);
  }
  for (const { text, calls } of cases) check(text, calls);
  fc.assert(
    fc.property(
      fc.array(fc.constantFrom(...cases), { minLength: 1, maxLength: 4 }),
      fc.constantFrom(' && ', ' || ', '; ', '\n'),
      (selected, join) => {
        const body = selected.map((c) => c.text).join(join);
        const expected = selected.flatMap((c) => c.calls);
        const ops = selected.flatMap(({ calls }, index) =>
          calls.map((_, i) => (i ? '&&' : index ? join.trim() || ';' : undefined)),
        );
        check(body, expected, ops);
        check('(' + body + ')', expected, ops);
        const literal = body.replaceAll("'", "'\\''");
        check("printf '%s' '" + literal + "'", ['printf']);
        check("cat <<'WOMBAT_EOF'\n" + body + '\nWOMBAT_EOF', ['cat']);
      },
    ),
    { seed: 12325, numRuns: 250 },
  );
});

test('package entries retain exactness and never turn ambiguous evidence into an entry', () => {
  for (const base of ['pnpm run test:unit', 'corepack pnpm run test:unit']) {
    const script = { manager: 'pnpm', name: 'test:unit' };
    assert.deepEqual(packageEntry(base), { ...script, entry: base, exact: true });
    assert.deepEqual(packageEntry(base + ' -- --scope all'), { ...script, entry: base, exact: false });
    for (const suffix of [
      ' &',
      ' | cat',
      ' && node scripts/build.ts',
      ' >log',
      ' <<< "text"',
      ' >log --cwd other',
      ' --dir=other',
      ' -Cother',
      ' && result=$?',
      ' ; result=$?',
      ' "$scope"',
      ' $(pnpm run test:unit)',
      ' "unfinished',
    ]) {
      assert.equal(packageEntry(base + suffix), undefined, suffix);
    }
  }
  for (const entry of ['npm run "test"', 'npm run  test', 'npm run \\\ntest', 'corepack pnpm run test']) {
    const manager = entry.startsWith('corepack') ? 'pnpm' : 'npm';
    assert.deepEqual(packageEntry(entry), { manager, name: 'test', entry, exact: true });
    assert.deepEqual(packageEntry(entry + ' -- --ci'), { manager, name: 'test', entry, exact: false });
  }
  const view = shellInvocations('env MODE=test corepack pnpm run "test:unit" |& cat; cd plugins');
  assert.deepEqual(view?.commands[0].script, { manager: 'pnpm', name: 'test:unit' });
  assert.equal(view?.commands[1].operator, '|&');
  assert.equal(view?.relocated, true);
  for (const text of [
    'echo "$(pnpm run test:unit)"',
    "printf '%s' 'pnpm run test:unit'",
    'cat <(pnpm run test:unit)',
    '# pnpm run test:unit',
  ]) {
    assert.deepEqual(
      shellInvocations(text)?.commands.filter((c) => c.script),
      [],
      text,
    );
  }
  for (const text of ['pnpm run "$name"', 'pnpm run test:*', 'pnpm run $name', 'pnpm run test:unit "$@"']) {
    assert.equal(shellInvocations(text)?.commands[0].uncertain, true, text);
  }
});

test('incomplete, unsupported or over-limit input cannot leave a partial tree for the next command', () => {
  for (const source of [
    'pnpm test &&',
    'pnpm test\0',
    'if false; then pnpm test; fi',
    'pnpm test; '.repeat(129),
    '('.repeat(49) + 'pnpm test' + ')'.repeat(49),
    ' '.repeat(16384) + 'pnpm test',
  ]) {
    assert.equal(shellInvocations(source), undefined);
    assert.equal(packageEntry('pnpm test')?.exact, true);
  }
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
