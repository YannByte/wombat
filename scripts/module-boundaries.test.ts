import { workspacePackageNames, workspacePackages } from './workspace-packages.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

test('package exports, portable contracts and independent plugin packages enforce import boundaries', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'wombat-module-boundaries-'));
  try {
    const write = (relative: string, contents: string) => {
      const file = path.join(root, relative);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, contents);
    };
    for (const owner of workspacePackages) {
      const plugin = owner.startsWith('plugins/');
      const manifest = {
        name: workspacePackageNames[owner],
        ...(plugin ? { dependencies: { cordis: '1.0.0' } } : {}),
      };
      write(owner + '/package.json', JSON.stringify(manifest));
      if (plugin) write(owner + '/src/plugin.ts', "import {defineComponent} from 'cordis';");
      write(owner + '/src/index.ts', '');
    }
    write('packages/wombat/src/index.ts', "import { run } from './composition/index.js';");
    write('packages/wombat/src/composition/index.ts', "import '@wombat/agent-dsh'; export { run } from '@wombat/workspace';");
    write('plugins/agents/dsh/src/session.ts', "import type {SessionProvider} from '@wombat/runtime'; import type {StaticAgentAdapter} from '@wombat/workspace';");
    write('packages/agent-support/src/helpers.ts', "import {object} from '@wombat/runtime/utilities'; import type {HistorySource} from '@wombat/workspace';");
    write('plugins/storage/src/index.ts', "import {DatabaseSync} from 'node:sqlite';");
    write('plugins/workspace/src/domain/check.ts', "import type {StoragePort} from '@wombat/runtime';");
    write('plugins/improvers/harness2/src/proposals/call.ts', "import type {StructuredCall} from '@wombat/runtime';");
    write('plugins/improvers/harness2/src/reflection/call.ts', "import type {CallContext} from '@wombat/runtime';");
    write('plugins/scorers/standard/src/grade.ts', "import type {ReviewSample,ContentVerdict} from '@wombat/evaluation';");
    write('plugins/diagnosis/src/groups/hooks.ts', "const id='hook.activation';");
    write('plugins/improvement/src/client.ts', "import type {EvaluationClient} from '@wombat/evaluation';");
    write('plugins/improvers/harness2/src/strategy.ts', "const parallelCompose=['merge','adopt','keep'];");
    write('plugins/improvement/contracts.ts', 'type Options=Record<string,string|string[]>;');
    write('plugins/improvement/src/decision.ts', "type Decision='edit'|'reuse'|'original'|'skip';");
    const script = fileURLToPath(new URL('./check-module-boundaries.mjs', import.meta.url));
    const run = () => spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024 });
    const valid = run();
    assert.equal(valid.status, 0, valid.stderr);

    const invalid = [
      // Sibling implementation imports & private deep imports (Decision 1 AC2)
      ['plugins/agents/dsh/src/environment.ts', "import '@wombat/environment-local';", /non-public package import/],
      ['plugins/environments/local/src/agent.ts', "import '@wombat/agent-codex';", /non-public package import/],
      ['plugins/evaluators/standard/src/leak.ts', 'ctx.structuredCall()', /only explicit inputs/],
      ['plugins/evaluators/standard/src/dispatch.ts', "const plugin={inject:['grade']};", /unexpected evaluation capability/],
      ['plugins/evaluators/standard/src/mount.ts', "import {trialPlugin} from '@wombat/evaluation';", /only Evaluation contract types/],
      ['plugins/scorers/standard/src/dispatch.ts', "const plugin={inject:['runTrial']};", /unexpected evaluation capability/],
      ['plugins/evaluators/standard/src/files.ts', "import 'node:fs';", /injected capability/],
      ['plugins/evaluators/standard/src/environment.ts', "import '@wombat/environment-local';", /non-public package import/],
      ['plugins/agents/dsh/src/cross.ts', "import '@wombat/agent-codex';", /non-public package import/],
      ['plugins/agents/dsh/src/deep.ts', "import '@wombat/agent-codex/src/session';", /non-public package import/],
      ['plugins/scorers/standard/src/deterministic.ts', "import './blind.js';", /independent scorer components/],
      ['plugins/scorers/standard/src/check.ts', "const plugin={name:'scorer.deterministic',inject:['structuredCall']};", /unexpected evaluation capability/],
      ['packages/runtime/src/concrete.ts', "import '@wombat/agent-dsh';", /non-public package import/],
      ['packages/agent-support/src/runtime.ts', "import {object} from '@wombat/runtime';", /portable helpers/],
      ['packages/agent-support/src/workspace.ts', "import '@wombat/workspace';", /portable helpers/],
      ['packages/agent-support/src/leak.ts', "import '@wombat/agent-codex';", /non-public package import/],
      ['packages/agent-support/src/cordis.ts', "import 'cordis';", /Cordis outside composition/],
      ['plugins/workspace/contracts.ts', "import '../evaluation/contract-fields.ts';", /only import declared schema fields/],
      ['plugins/improvement/contracts.ts', "const strategy='parallel';", /Harness² scheduling/],
      ['packages/runtime/src/roles.ts', "const role='diagnoser';", /select business roles/],
      ['plugins/interfaces/cli/src/private.ts', "import {matchingCases} from '@wombat/workspace';", /CLI must use public operations/],
      ['packages/runtime/src/storage.ts', 'interface EvaluationFiles {}', /domain contracts/],
      ['plugins/improvement/src/leak.ts', "type Ports=Omit<EvaluationPorts,'execute'>;", /evaluation client/],
      ['plugins/improvement/src/backdoor.ts', "import '@wombat/improver-harness2';", /non-public package import/],
      ['plugins/improvement/src/options.ts', "const labels=budget.options.directions;", /Harness² scheduling/],
      ['plugins/improvement/src/strategy.ts', 'const parallelCompose=()=>[];', /Harness² scheduling/],
      ['plugins/improvement/src/action.ts', "const direction='invariant';", /Harness² policy/],
      ['plugins/agents/dsh/src/rule.ts', "const name='hook.activation';", /static rule/],
      ['plugins/workspace/src/rule.ts', "const name='permission.task';", /static rule/],
      ['plugins/workspace/src/lessons.ts', 'type EvidenceResolver=()=>void;', /verified lesson evidence/],
      ['plugins/evaluation/src/role.ts', 'interface RoleContext {}', /common call contracts/],
      ['plugins/scorers/standard/src/leak.ts', 'type Grade=(t:EvaluationTrial)=>void;', /return verdicts/],
      ['plugins/improvers/harness2/src/proposals/leak.ts', "import type {Advise} from '@wombat/evaluation';", /non-public package import/],
      ['plugins/improvers/harness2/src/reflection/leak.ts', "export * from '@wombat/evaluation';", /non-public package import/],
      ['plugins/improvers/rules/src/foreign-port.ts', "import type {WorkspaceStorage as Port} from '@wombat/runtime';", /foreign storage/],
      ['plugins/improvement/src/foreign-owner.ts', "const read = ctx => ctx.get('evaluationStorage');", /foreign storage/],
      ['plugins/workspace/src/reverse.ts', "import '@wombat/improver-rules';", /non-public package import/],
      ['plugins/improvers/rules/src/reverse.ts', "import '@wombat/evaluation';", /non-public package import/],
      ['plugins/diagnosis/src/reverse.ts', "import '@wombat/evaluation';", /non-public package import/],
      ['plugins/diagnosis/src/store.ts', "const read=ctx=>ctx.workspaceStorage;", /foreign storage/],
      ['plugins/workspace/src/reverse.ts', "import '@wombat/diagnosis';", /non-public package import/],
      ['plugins/evaluation/src/reverse.ts', "import '@wombat/improver-rules';", /non-public package import/],
      ['plugins/agents/codex/src/plugin.ts', "import type {Context} from 'cordis';", /register services directly/],
      ['plugins/storage/src/nested/plugin.ts', "import 'cordis';", /Cordis outside composition/],
      ['packages/runtime/src/command.ts', "import type {OperationInput} from '@wombat/protocol';", /non-public package import/],
      ['plugins/evaluation/src/record.ts', "import {validateHarnessResult} from '@wombat/protocol';", /non-public package import/],
      ['packages/runtime/src/files.ts', "import 'node:fs/promises';", /use an injected capability/],
      ['packages/runtime/src/provider.ts', "import '@wombat/storage';", /non-public package import/],
      ['plugins/workspace/src/service.ts', "import '@wombat/evaluation';", /non-public package import/],
      ['plugins/evaluation/src/service.ts', "import '@wombat/improvement';", /non-public package import/],
      ['plugins/improvement/src/domain.ts', "import 'cordis';", /Cordis outside composition/],
      ['packages/runtime/src/process.ts', "import '@wombat/workspace';", /non-public package import/],
      ['packages/runtime/src/contracts.ts', "export type Info = import('node:fs').Stats;", /portable and dependency-free/],
      ['packages/wombat/src/internal.ts', "import '@wombat/workspace/src/service';", /non-public package import/],
      ['packages/wombat/src/relative.ts', "import '../../../plugins/workspace/src/index.js';", /cross-package relative import/],
      ['packages/wombat/src/absolute.ts', "import 'file:///outside/index.js';", /absolute source import/],
      ['plugins/interfaces/cli/src/bypass.ts', "import '@wombat/storage';", /non-public package import/],
      ['plugins/interfaces/cli/src/maintenance.ts', "import '@wombat/maintenance';", /CLI must use public operations/],
      ['plugins/maintenance/src/bypass.ts', "import '@wombat/evaluation';", /non-public package import/],
      ['packages/wombat/src/bypass.ts', "import '@wombat/improvement';", /CLI must use public operations/],
      ['packages/wombat/src/direct.ts', "import './composition/approval.js';", /CLI must use public operations/],
      ['plugins/evaluation/src/agent.ts', "const load = () => import('@wombat/agent-dsh');", /non-public package import/],
      ['plugins/evaluation/src/db.ts', "import 'node:sqlite';", /use an injected capability/],
      ['plugins/workspace/src/db.ts', "export * from '@wombat/runtime/database';", /non-public package import/],
      ['plugins/improvement/src/spawn.ts', "import process = require('node:child_process');", /use an injected capability/],
      ['plugins/agents/codex/src/session.ts', "import type {SessionProvider} from '@wombat/evaluation';", /non-public package import/],
      ['plugins/agents/codex/src/link.ts', "export * from '@wombat/evaluator-standard';", /non-public package import/],
      ['plugins/evaluators/standard/src/write.ts', "import '@wombat/workspace';", /non-public package import/],
      ['plugins/diagnosis/src/groups/domain.ts', "import 'cordis';", /Cordis outside composition/],
    ] as const;
    for (const [file, contents] of invalid) write(file, contents);
    write('plugins/undeclared/package.json', '{}');
    write('plugins/agents/package.json', '{}');
    write('plugins/scorers/src/index.ts', '');
    write('packages/runtime/package.json', '{"name":"@wombat/runtime","dependencies":{"runtime-library":"1.0.0"}}');
    rmSync(path.join(root, 'plugins/evaluators/standard/src/plugin.ts'));
    write('plugins/evaluators/standard/package.json', '{"name":"@wombat/evaluator-standard"}');
    const failed = run();
    assert.match(failed.stderr, /plugins\/evaluators\/standard: missing Cordis entry/);
    assert.match(failed.stderr, /plugins\/evaluators\/standard\/package\.json: missing direct Cordis dependency/);
    assert.match(failed.stderr, /plugins\/agents\/package\.json: category directory must not own a package manifest/);
    assert.match(failed.stderr, /plugins\/scorers\/src: category directory must not contain aggregate exports or source/);
    assert.equal(failed.status, 1);
    const diagnostics = failed.stderr.split('\n');
    for (const [file, , message] of invalid) {
      assert.ok(diagnostics.some(line => line.startsWith(file + ':') && message.test(line)), file + '\n' + failed.stderr);
    }
    assert.match(failed.stderr, /plugins\/undeclared: package is missing/);
    assert.match(failed.stderr, /packages\/runtime\/package\.json: unexpected dependencies dependency runtime-library/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
