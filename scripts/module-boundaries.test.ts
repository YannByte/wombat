import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

test('package exports, portable protocol and engine layers enforce import boundaries', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'wombat-module-boundaries-'));
  try {
    const write = (relative: string, contents: string) => {
      const file = path.join(root, relative);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, contents);
    };
    for (const owner of ['protocol', 'engine', 'cli']) {
      write(owner + '/package.json', '{}');
      write(owner + '/src/index.ts', '');
    }
    write('cli/src/index.ts', "import { enableInstalledCompileCache } from '@wombat/engine/runtime';");
    write('engine/src/application/harness.ts', "export { check } from '../domains/check/index.js';");
    write('engine/src/domains/check/index.ts', "import type { Host } from '../../hosts/ports.js'; export const check = true;");
    const script = fileURLToPath(new URL('./check-module-boundaries.mjs', import.meta.url));
    const run = () => spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8', timeout: 10000, maxBuffer: 65536 });
    const valid = run();
    assert.equal(valid.status, 0, valid.stderr);

    const invalid = [
      ['protocol/src/internal.ts', "export type Info = import('node:fs').Stats;", /portable and dependency-free/],
      ['cli/src/internal.ts', "import '@wombat/engine/src/application/harness';", /non-public package import/],
      ['cli/src/relative.ts', "import '../../engine/src/index.js';", /cross-package relative import/],
      ['cli/src/absolute.ts', "import 'file:///outside/index.js';", /absolute source import/],
      ['engine/src/application/internal.ts', "import '../domains/check/records.js';", /engine layer import/],
      ['engine/src/domains/change/index.ts', "export * from '../check/records.js';", /engine layer import/],
      ['engine/src/domains/evaluation/index.ts', "const load = () => import('../../hosts/codex/skill-probe.js');", /engine layer import/],
      ['engine/src/domains/evaluation/spawn.ts', "import process = require('node:child_process');", /domain subprocess import/],
      ['engine/src/domains/evaluation/process.ts', "import '../../infra/process.js';", /engine layer import/],
    ] as const;
    for (const [file, contents] of invalid) write(file, contents);
    write('protocol/package.json', '{"dependencies":{"runtime-library":"1.0.0"}}');
    const failed = run();
    assert.equal(failed.status, 1);
    const diagnostics = failed.stderr.split('\n');
    for (const [file, , message] of invalid) {
      assert.ok(diagnostics.some(line => line.startsWith(file + ':') && message.test(line)), file + '\n' + failed.stderr);
    }
    assert.match(failed.stderr, /protocol\/package\.json: unexpected dependencies dependency runtime-library/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
