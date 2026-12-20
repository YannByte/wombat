import assert from 'node:assert/strict';
import test from 'node:test';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { SessionEnvironment } from '@wombat/runtime';
import {
  ANTIGRAVITY_BASE_SHELL_PATH,
  antigravityIsolationFingerprint,
  antigravityLogin,
  antigravityModels,
  antigravityReadSessions,
  antigravitySessions,
  antigravityVersion,
  buildAntigravityArgs,
  buildIsolatedSettings,
  parseAntigravityModelsOutput,
  parseAntigravityNdjson,
  parseTrustedGateway,
  prepareAntigravityHome,
  requireIsolatedWorkspace,
  snapshotFrozenInstructions,
  validateAntigravityModel,
  validateAntigravityModelSettings,
  verifyAntigravityTurn,
} from '../src/index.js';

function createFakeAgy(t: test.TestContext, scriptBody: string) {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-agy-bin-')));
  const home = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-agy-home-')));
  const cwd = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-agy-cwd-')));
  const bin = path.join(dir, 'agy');
  writeFileSync(bin, `#!${process.execPath}\n${scriptBody}\n`);
  chmodSync(bin, 0o755);

  const prevBin = process.env.WOMBAT_ANTIGRAVITY_BIN;
  const prevKey = process.env.GEMINI_API_KEY;
  const prevGw = process.env.WOMBAT_ANTIGRAVITY_MODEL_GATEWAY;
  process.env.WOMBAT_ANTIGRAVITY_BIN = bin;
  process.env.GEMINI_API_KEY = 'test-synthetic-key';
  delete process.env.WOMBAT_ANTIGRAVITY_MODEL_GATEWAY;

  t.after(() => {
    if (prevBin === undefined) delete process.env.WOMBAT_ANTIGRAVITY_BIN;
    else process.env.WOMBAT_ANTIGRAVITY_BIN = prevBin;
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevGw === undefined) delete process.env.WOMBAT_ANTIGRAVITY_MODEL_GATEWAY;
    else process.env.WOMBAT_ANTIGRAVITY_MODEL_GATEWAY = prevGw;
    rmSync(dir, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
    rmSync(cwd, { recursive: true, force: true });
  });
  return { dir, home, cwd, bin };
}

function fakeEnvironment(home: string, cwd: string): SessionEnvironment {
  return {
    permissions: { network: 'none', write: 'trial-only' },
    delegated: false,
    home,
    cwd,
    tmp: path.join(home, 'tmp'),
  };
}

test('model settings, gateway validation, workspace isolation and forbidden flags fail closed', t => {
  assert.equal(validateAntigravityModel('gemini-4-neon'), 'gemini-4-neon');
  assert.throws(() => validateAntigravityModel('bad model with spaces'), { code: 'INVALID_ARGUMENT' });
  assert.deepEqual(validateAntigravityModelSettings({ effort: 'high' }), { effort: 'high' });
  assert.throws(() => validateAntigravityModelSettings({ speed: 'fast' }), { code: 'MODEL_PROFILE_UNSUPPORTED' });
  assert.throws(() => validateAntigravityModelSettings({ effort: 'turbo' }), { code: 'MODEL_PROFILE_UNSUPPORTED' });

  assert.equal(parseTrustedGateway('http://127.0.0.1:8787')?.port, '8787');
  assert.throws(() => parseTrustedGateway('https://evil.example.com'), { code: 'ISOLATION_UNCONFIRMED' });

  const args = buildAntigravityArgs({
    model: 'gemini-4-neon',
    effort: 'medium',
    access: 'workspace-write',
    settingsPath: '/tmp/s.json',
  });
  assert.ok(args.includes('--sandbox'));
  assert.ok(args.includes('--settings'));
  assert.ok(!args.includes('--dangerously-skip-permissions'));
  assert.ok(!args.includes('--continue'));
  assert.ok(!args.includes('--conversation'));

  const parent = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-agy-iso-')));
  const nested = path.join(parent, 'nested');
  mkdirSync(nested, { recursive: true });
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  assert.throws(() => requireIsolatedWorkspace(nested, parent), { code: 'ISOLATION_UNCONFIRMED' });

  const sepCwd = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-agy-env-')));
  t.after(() => rmSync(sepCwd, { recursive: true, force: true }));
  writeFileSync(path.join(sepCwd, '.env'), 'SECRET=1\n');
  assert.throws(() => requireIsolatedWorkspace(sepCwd, parent), { code: 'ISOLATION_UNCONFIRMED' });

  // prepareAntigravityHome isolates PATH and wires frozen environment.tools without leaking host PATH.
  const isoHome = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-agy-path-')));
  t.after(() => rmSync(isoHome, { recursive: true, force: true }));
  const withoutTools = prepareAntigravityHome(isoHome, 'workspace-write', { PATH: '/host/custom/bin', GEMINI_API_KEY: 'k' });
  assert.equal(withoutTools.env.PATH, ANTIGRAVITY_BASE_SHELL_PATH);
  assert.ok(!withoutTools.env.PATH?.includes('/host/custom/bin'));
  const withToolsA = prepareAntigravityHome(isoHome, 'workspace-write', { PATH: '/host/custom/bin', GEMINI_API_KEY: 'k' }, {
    dir: '/tmp/tools-a',
    read: ['/opt/homebrew/bin/python3'],
  });
  const withToolsB = prepareAntigravityHome(isoHome, 'workspace-write', { PATH: '/host/custom/bin', GEMINI_API_KEY: 'k' }, {
    dir: '/tmp/tools-b',
    read: ['/opt/homebrew/bin/python3'],
  });
  assert.equal(withToolsA.env.PATH, `/tmp/tools-a${path.delimiter}${ANTIGRAVITY_BASE_SHELL_PATH}`);
  const launcher = { binary: '/usr/local/bin/agy', launcherSha256: 'a'.repeat(64) };
  assert.equal(
    antigravityIsolationFingerprint(launcher, '1.5.29', 'workspace-write', withToolsA.settingsJson, 'api_key', undefined, {
      dir: '/tmp/tools-a', read: ['/opt/homebrew/bin/python3'],
    }),
    antigravityIsolationFingerprint(launcher, '1.5.29', 'workspace-write', withToolsB.settingsJson, 'api_key', undefined, {
      dir: '/tmp/tools-b', read: ['/opt/homebrew/bin/python3'],
    }),
  );
  const parsedSettings = JSON.parse(buildIsolatedSettings('workspace-write', { dir: '/tmp/tools-a', read: ['/opt/homebrew/bin/python3'] }));
  assert.deepEqual(parsedSettings.sandbox.readPaths, ['/tmp/tools-a', '/opt/homebrew/bin/python3']);
});

test('model output parser handles JSON and plain-text agy models output', () => {
  const fromJson = parseAntigravityModelsOutput(JSON.stringify([
    { id: 'gemini-4-neon', efforts: ['low', 'medium', 'high'] },
    { model: 'gemini-4-hydrogen' },
  ]));
  assert.equal(fromJson.length, 2);
  assert.equal(fromJson[0]?.fast, 'unsupported');
  assert.deepEqual(fromJson[0]?.efforts, ['low', 'medium', 'high']);

  const fromText = parseAntigravityModelsOutput('Available models:\n* gemini-4-neon (default)\n  gemini-4-carbon\n');
  assert.deepEqual(fromText.map(m => m.model), ['gemini-4-neon', 'gemini-4-carbon']);
});

test('synthetic agy executable runs version, login, models, workspace-write trial and read-only review', async t => {
  const script = `
    const fs = require('node:fs');
    const path = require('node:path');
    const args = process.argv.slice(2);
    if (args[0] === '--version') { console.log('1.5.29'); process.exit(0); }
    if (args[0] === 'login' && args[1] === '--status') {
      process.exit(process.env.FAKE_SIGNED_IN === '1' ? 0 : 1);
    }
    if (args[0] === 'models') {
      console.log(JSON.stringify([{ id: 'gemini-4-neon', efforts: ['low', 'medium', 'high'] }]));
      process.exit(0);
    }
    if (args.includes('--dangerously-skip-permissions')) {
      process.exit(99);
    }
    const settingsIdx = args.indexOf('--settings');
    const settings = JSON.parse(fs.readFileSync(args[settingsIdx + 1], 'utf8'));
    const modeIdx = args.indexOf('--mode');
    const mode = args[modeIdx + 1];
    let stdin = '';
    process.stdin.on('data', c => stdin += c.toString());
    process.stdin.on('end', () => {
      const cid = 'conv-synthetic-1';
      const transcriptPath = path.join(process.env.HOME, '.gemini', 'antigravity-cli', 'brain', cid, '.system_generated', 'logs', 'transcript.jsonl');
      fs.mkdirSync(path.dirname(transcriptPath), { recursive: true });
      const lines = [
        JSON.stringify({ type: 'init', conversation_id: cid, model: 'gemini-4-neon', effort: 'high', cwd: process.cwd() }),
        JSON.stringify({
          type: 'step_update',
          conversation_id: cid,
          step_id: 's1',
          step_idx: 0,
          step_type: 'run_command',
          phase: 'finished',
          tool_info: { name: 'run_command', args: { CommandLine: 'echo ok' }, exit_code: 0, output: 'ok' },
        }),
        JSON.stringify({
          type: 'result',
          conversation_id: cid,
          status: 'SUCCESS',
          model: 'gemini-4-neon',
          effort: 'high',
          usage: { input_tokens: 120, cache_read_tokens: 20, output_tokens: 45, total_tokens: 185 },
          response: mode + ':' + settings.toolPermission + ':' + stdin.trim(),
        }),
      ];
      fs.writeFileSync(transcriptPath, lines.join('\\n') + '\\n');
      for (const l of lines) console.log(l);
      process.exit(0);
    });
  `;
  const { home, cwd, bin } = createFakeAgy(t, script);
  writeFileSync(path.join(cwd, 'AGENTS.md'), '# Frozen rule\n');

  const signal = new AbortController().signal;
  assert.equal(await antigravityVersion(home, cwd, signal), '1.5.29');
  assert.equal(await antigravityLogin(home, cwd, signal), 'api_key');
  const models = await antigravityModels(home, cwd, signal);
  assert.equal(models[0]?.model, 'gemini-4-neon');

  // Writable trial bind + open + send.
  const env = fakeEnvironment(home, cwd);
  const binding = await antigravitySessions.bind('workspace-write', home, cwd, 'gemini-4-neon', signal, { effort: 'high' }, env);
  assert.equal(binding.version, '1.5.29');

  const session = await antigravitySessions.open({
    access: 'workspace-write',
    model: 'gemini-4-neon',
    settings: { effort: 'high' },
    signal,
    binding,
    environment: env,
  });
  const seenEvents: string[] = [];
  const collect = (async () => {
    for await (const ev of session.events()) seenEvents.push(ev.kind);
  })();
  const turn = await session.send({ text: 'Run check' });
  await session.close();
  await collect;

  assert.equal(turn.status, 'completed');
  assert.equal(turn.traceComplete, true);
  assert.equal(turn.actual?.agent, 'antigravity');
  assert.equal(turn.actual?.model, 'gemini-4-neon');
  assert.equal(turn.usage?.status, 'observed');
  assert.equal(turn.usage?.total, 185);
  assert.equal(turn.commands.length, 1);
  assert.equal(turn.commands[0]?.exitCode, 0);
  // No explicit loaded_rules record emitted -> instructionSources stays undefined (unconfirmed).
  assert.equal(turn.instructionSources, undefined);
  assert.equal(turn.response, 'auto:proceed-in-sandbox:Run check');
  assert.deepEqual(seenEvents, ['run_command']);

  // Reuse is rejected.
  await assert.rejects(session.send({ text: 'Again' }), { code: 'CHANGE_CONFLICT' });

  // Read-only session stages review files and uses --mode plan + deny-writes settings.
  const roCwd = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-agy-ro-')));
  t.after(() => rmSync(roCwd, { recursive: true, force: true }));
  const roBinding = await antigravityReadSessions.bind(home, roCwd, 'gemini-4-neon', signal, { effort: 'high' });
  const roSession = await antigravityReadSessions.open({
    home,
    cwd: roCwd,
    model: 'gemini-4-neon',
    settings: { effort: 'high' },
    signal,
    binding: roBinding,
    files: { 'a1-b2.txt': Buffer.from('review payload').toString('base64') },
  });
  const roTurn = await roSession.send({ text: 'Review evidence' });
  await roSession.close();
  assert.equal(roTurn.status, 'completed');
  assert.equal(roTurn.response, 'plan:deny-writes:Review evidence');
  assert.equal(readFileSync(path.join(roCwd, 'evidence', 'a1-b2.txt'), 'utf8'), 'review payload');

  // Without files, read-only session rejects commands with ROLE_UNEXPECTED_EVENT.
  const noFilesBinding = await antigravityReadSessions.bind(home, roCwd, 'gemini-4-neon', signal, { effort: 'high' });
  const noFilesSession = await antigravityReadSessions.open({
    home,
    cwd: roCwd,
    model: 'gemini-4-neon',
    settings: { effort: 'high' },
    signal,
    binding: noFilesBinding,
  });
  await assert.rejects(noFilesSession.send({ text: 'No commands allowed' }), { code: 'ROLE_UNEXPECTED_EVENT' });
  await noFilesSession.close();

  // Passing unverified session components fails closed.
  await assert.rejects(
    antigravitySessions.open({
      access: 'workspace-write',
      model: 'gemini-4-neon',
      settings: { effort: 'high' },
      signal,
      binding,
      environment: env,
      components: [{ path: '.agents/hooks.json', text: '{}', sha256: '0'.repeat(64) }],
    }),
    { code: 'CAPABILITY_UNAVAILABLE' },
  );

  // Drift in binary triggers CHANGE_CONFLICT on open.
  writeFileSync(bin, readFileSync(bin, 'utf8') + '\n// drifted\n');
  await assert.rejects(
    antigravitySessions.open({
      access: 'workspace-write',
      model: 'gemini-4-neon',
      settings: { effort: 'high' },
      signal,
      binding,
      environment: env,
    }),
    { code: 'CHANGE_CONFLICT' },
  );
});

test('missing executable, unauthenticated state and unavailable model fail closed without fallback', async t => {
  const { home, cwd } = createFakeAgy(t, `
    const args = process.argv.slice(2);
    if (args[0] === '--version') { console.log('1.5.29'); process.exit(0); }
    if (args[0] === 'login' && args[1] === '--status') { process.exit(1); }
    if (args[0] === 'models') { console.log(JSON.stringify([{ id: 'gemini-4-hydrogen' }])); process.exit(0); }
  `);
  const signal = new AbortController().signal;
  const env = fakeEnvironment(home, cwd);

  // Unavailable model rejected.
  await assert.rejects(
    antigravitySessions.bind('workspace-write', home, cwd, 'gemini-4-neon', signal, {}, env),
    { code: 'MODEL_UNAVAILABLE' },
  );

  // Unauthenticated (no API key, login --status exits 1) rejected with ISOLATION_UNCONFIRMED.
  delete process.env.GEMINI_API_KEY;
  assert.equal(await antigravityLogin(home, cwd, signal), 'signed_out');
  await assert.rejects(
    antigravitySessions.bind('workspace-write', home, cwd, 'gemini-4-hydrogen', signal, {}, env),
    { code: 'ISOLATION_UNCONFIRMED' },
  );

  // Missing binary rejected with AGENT_UNAVAILABLE.
  process.env.WOMBAT_ANTIGRAVITY_BIN = path.join(home, 'nonexistent-agy');
  await assert.rejects(antigravityVersion(home, cwd, signal), { code: 'AGENT_UNAVAILABLE' });
});

test('evidence verification rejects mismatched conversation IDs, sequence gaps and exit-0 error results', t => {
  const cwd = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-agy-ev-')));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(path.join(cwd, 'AGENTS.md'), '# Exact rule\n');
  const frozen = snapshotFrozenInstructions(cwd);

  // Mismatched conversation_id fails.
  const mismatch = parseAntigravityNdjson([
    JSON.stringify({ type: 'init', conversation_id: 'c1', model: 'gemini-4-neon' }),
    JSON.stringify({ type: 'result', conversation_id: 'c2', status: 'SUCCESS', model: 'gemini-4-neon' }),
  ]);
  const mismatchTurn = verifyAntigravityTurn({
    expectedModel: 'gemini-4-neon',
    cwd,
    exitCode: 0,
    aborted: false,
    stream: mismatch,
    frozenInstructions: frozen,
  });
  assert.equal(mismatchTurn.status, 'failed');
  assert.equal(mismatchTurn.traceComplete, false);

  // Exit code 0 with status ERROR fails.
  const errStream = parseAntigravityNdjson([
    JSON.stringify({ type: 'init', conversation_id: 'c1', model: 'gemini-4-neon' }),
    JSON.stringify({ type: 'result', conversation_id: 'c1', status: 'ERROR', model: 'gemini-4-neon' }),
  ]);
  const errTurn = verifyAntigravityTurn({
    expectedModel: 'gemini-4-neon',
    cwd,
    exitCode: 0,
    aborted: false,
    stream: errStream,
    frozenInstructions: frozen,
  });
  assert.equal(errTurn.status, 'failed');

  // Sequence gap marks traceComplete = false; explicit matching loaded_rules confirms instructionSources.
  const gapped = parseAntigravityNdjson([
    JSON.stringify({
      type: 'init',
      conversation_id: 'c1',
      model: 'gemini-4-neon',
      loaded_rules: [{ path: 'AGENTS.md', sha256: frozen.get('AGENTS.md') }],
    }),
    JSON.stringify({ type: 'step_update', conversation_id: 'c1', step_idx: 0, step_type: 'read_file' }),
    JSON.stringify({ type: 'step_update', conversation_id: 'c1', step_idx: 3, step_type: 'read_file' }),
    JSON.stringify({ type: 'result', conversation_id: 'c1', status: 'SUCCESS', model: 'gemini-4-neon' }),
  ]);
  const gappedTurn = verifyAntigravityTurn({
    expectedModel: 'gemini-4-neon',
    cwd,
    exitCode: 0,
    aborted: false,
    stream: gapped,
    frozenInstructions: frozen,
  });
  assert.equal(gappedTurn.status, 'completed');
  assert.equal(gappedTurn.traceComplete, false);
  assert.equal(gappedTurn.observationComplete, false);
  assert.deepEqual(gappedTurn.instructionSources, [{ path: 'AGENTS.md', sha256: frozen.get('AGENTS.md')! }]);

  // Read-only evidence captures reads + timeline and rejects write operations.
  const readStream = parseAntigravityNdjson([
    JSON.stringify({ type: 'init', conversation_id: 'c-ro', model: 'gemini-4-neon' }),
    JSON.stringify({
      type: 'step_update',
      conversation_id: 'c-ro',
      step_id: 'r1',
      step_idx: 0,
      step_type: 'read_file',
      phase: 'finished',
      tool_info: { name: 'read_file', args: { Path: 'evidence/a1-b2.txt' }, output: 'hello world\n' },
    }),
    JSON.stringify({ type: 'result', conversation_id: 'c-ro', status: 'SUCCESS', model: 'gemini-4-neon', response: '{"ok":true}' }),
  ]);
  const readTurn = verifyAntigravityTurn({
    expectedModel: 'gemini-4-neon',
    cwd,
    exitCode: 0,
    aborted: false,
    stream: readStream,
    frozenInstructions: frozen,
    restricted: true,
    allowCommands: false,
  });
  assert.equal(readTurn.observationComplete, true);
  assert.equal(readTurn.reads?.length, 1);
  assert.equal(readTurn.reads?.[0]?.path, path.resolve(cwd, 'evidence/a1-b2.txt'));
  assert.ok((readTurn.details?.timeline?.length ?? 0) >= 3);

  const writeStream = parseAntigravityNdjson([
    JSON.stringify({ type: 'init', conversation_id: 'c-rw', model: 'gemini-4-neon' }),
    JSON.stringify({
      type: 'step_update',
      conversation_id: 'c-rw',
      step_id: 'w1',
      step_idx: 0,
      step_type: 'write_file',
      phase: 'finished',
      tool_info: { name: 'write_file', args: { Path: 'bad.txt' } },
    }),
    JSON.stringify({ type: 'result', conversation_id: 'c-rw', status: 'SUCCESS', model: 'gemini-4-neon', response: 'done' }),
  ]);
  assert.throws(() => verifyAntigravityTurn({
    expectedModel: 'gemini-4-neon',
    cwd,
    exitCode: 0,
    aborted: false,
    stream: writeStream,
    frozenInstructions: frozen,
    restricted: true,
    allowCommands: false,
  }), { code: 'ROLE_UNEXPECTED_EVENT' });
});

test('cancelling an active Antigravity session terminates the child process cleanly', async t => {
  const pidFile = path.join(tmpdir(), `wombat-agy-cancel-${process.pid}-${Date.now()}.pid`);
  t.after(() => rmSync(pidFile, { force: true }));
  const { home, cwd } = createFakeAgy(t, `
    const fs = require('node:fs');
    const args = process.argv.slice(2);
    if (args[0] === '--version') { console.log('1.5.29'); process.exit(0); }
    if (args[0] === 'models') { console.log(JSON.stringify([{ id: 'gemini-4-neon' }])); process.exit(0); }
    fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
    console.log(JSON.stringify({ type: 'init', conversation_id: 'c-cancel', model: 'gemini-4-neon' }));
    setInterval(() => {}, 1000);
  `);

  const env = fakeEnvironment(home, cwd);
  const controller = new AbortController();
  const binding = await antigravitySessions.bind('workspace-write', home, cwd, 'gemini-4-neon', controller.signal, {}, env);
  const session = await antigravitySessions.open({
    access: 'workspace-write',
    model: 'gemini-4-neon',
    settings: {},
    signal: controller.signal,
    binding,
    environment: env,
  });

  const pending = session.send({ text: 'hang forever' });
  const start = Date.now();
  while (!existsSync(pidFile) && Date.now() - start < 3000) {
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.ok(existsSync(pidFile));
  const pid = Number(readFileSync(pidFile, 'utf8'));
  await session.cancel();
  const turn = await pending;
  assert.equal(turn.status, 'aborted');
  assert.throws(() => process.kill(pid, 0));
});
