import assert from 'node:assert/strict';
import test from 'node:test';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import { digest } from '@wombat/runtime';
import {
  DSH_HEADLESS_ARGS,
  dshSessions,
  locateNativeSession,
  parseDshModelRoute,
  parseNdjsonLines,
  snapshotFrozenInstructions,
  validateDshModelSettings,
  verifyDshTurn,
  writeSeatbeltProfile,
} from '../src/index.js';

function createFakeDsh(dir: string, scriptBody: string, name = 'dsh'): string {
  const file = path.join(dir, name);
  writeFileSync(file, `#!${process.execPath}\n${scriptBody}\n`, { mode: 0o700 });
  chmodSync(file, 0o700);
  return realpathSync(file);
}

const FAKE_DSH_BODY = `
const fs = require('node:fs');
const path = require('node:path');
const { zstdCompressSync } = require('node:zlib');
const { spawn } = require('node:child_process');

const args = process.argv.slice(2);
if (args[0] === '--version') {
  console.log('dsh 1.4.0');
  process.exit(0);
}
if (args[0] === 'headless' && args.includes('--probe')) {
  const modeFile = path.join(__dirname, 'probe-mode.txt');
  const mode = fs.existsSync(modeFile) ? fs.readFileSync(modeFile, 'utf8').trim() : 'ok';
  if (mode === 'no_isolation') {
    console.log(JSON.stringify({
      models: [{ provider: 'deepseek-official', model: 'deepseek-flash', available: true, reasoningEfforts: ['low', 'high'] }],
      isolation: { networkDisabled: false, credentialsIsolated: false, workspaceOnly: true },
    }));
    process.exit(0);
  }
  if (mode === 'default_only') {
    console.log(JSON.stringify({
      models: [{ provider: 'deepseek-official', model: 'deepseek-flash', default: true, available: false, reasoningEfforts: [] }],
      isolation: { networkDisabled: true, credentialsIsolated: true, workspaceOnly: true, toolsFingerprint: 'tools-v1' },
    }));
    process.exit(0);
  }
  console.log(JSON.stringify({
    models: [
      { provider: 'deepseek-official', model: 'deepseek-flash', default: true, available: true, reasoningEfforts: ['medium', 'high'] },
    ],
    isolation: { networkDisabled: true, credentialsIsolated: true, workspaceOnly: true, toolsFingerprint: 'tools-v1' },
  }));
  process.exit(0);
}

if (args[0] === 'headless') {
  let prompt = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => { prompt += chunk; });
  process.stdin.on('end', () => {
    const cwd = process.cwd();
    const dshHome = process.env.DSH_HOME;
    const sessionsDir = path.join(dshHome, 'sessions');
    fs.mkdirSync(sessionsDir, { recursive: true });
    const sessionId = 'sess-' + Math.random().toString(16).slice(2, 10);

    // Verify isolation environment: no personal secret leak, private HOME and DSH_HOME.
    if (process.env.PERSONAL_SECRET_SHOULD_NOT_LEAK) {
      console.error('LEAKED_ENV');
      process.exit(2);
    }

    if (prompt.includes('LONG_CANCEL_TASK')) {
      const pidFile = path.join(cwd, 'descendant.pid');
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      fs.writeFileSync(pidFile, String(child.pid));
      console.log(JSON.stringify({ type: 'session/start', sessionId }));
      console.log(JSON.stringify({ type: 'tool/call', data: { callId: 'c1', name: 'shell', arguments: { command: 'sleep 60' } } }));
      // Keep running until cancelled by SIGTERM/SIGKILL.
      setInterval(() => {
        console.log(JSON.stringify({ type: 'progress', sessionId, chunk: 'x'.repeat(1024) }));
      }, 50);
      return;
    }

    const agentsFile = path.join(cwd, 'AGENTS.md');
    const hasInstructions = fs.existsSync(agentsFile);
    const instructionSources = hasInstructions
      ? [{ path: 'AGENTS.md', content: fs.readFileSync(agentsFile, 'utf8') }]
      : [];
    const fullOutput = 'COMPLETE_NATIVE_OUTPUT_' + 'Z'.repeat(500);
    if (hasInstructions) {
      fs.writeFileSync(path.join(cwd, 'deliverable.txt'), 'produced-with-revision');
    }

    const nativeRows = [
      { type: 'session', id: sessionId, cwd, isSeeded: false },
      { type: 'agent-instructions', seq: 0, data: { sources: instructionSources, truncated: false } },
      { type: 'model/request', seq: 1, data: { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'medium' } },
      { type: 'tool/call', seq: 2, data: { callId: 'call-1', name: 'shell', arguments: { command: 'echo ok' } } },
      { type: 'tool/result', seq: 3, data: { callId: 'call-1', exitCode: 0, message: { source: { callId: 'call-1' }, content: [{ type: 'text', text: fullOutput }] } } },
      { type: 'model/response', seq: 4, data: { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'medium', usage: { inputTokens: 120, cachedInputTokens: 20, outputTokens: 45, totalTokens: 165 } } },
      { type: 'assistant/message', seq: 5, data: { message: { content: [{ type: 'reasoning', text: 'PRIVATE_THOUGHT' }, { type: 'text', text: 'Task finished: ' + prompt.trim() }] } } },
      { type: 'final', seq: 6, sessionId, reason: { kind: 'completed' } },
    ];
    const encoded = zstdCompressSync(Buffer.from(nativeRows.map(r => JSON.stringify(r)).join('\\n')));
    fs.writeFileSync(path.join(sessionsDir, sessionId + '.jsonl.zstd'), encoded);

    // Simulate stdout NDJSON with truncated long output (recovered from native .jsonl.zstd record).
    console.log(JSON.stringify({ type: 'session/start', sessionId }));
    console.log(JSON.stringify({ type: 'tool/call', data: { callId: 'call-1', name: 'shell', arguments: { command: 'echo ok' } } }));
    console.log(JSON.stringify({ type: 'tool/result', truncated: true, data: { callId: 'call-1', exitCode: 0, output: 'TRUNCATED...' } }));
    console.log(JSON.stringify({ type: 'final', sessionId, reason: { kind: 'completed' } }));
    process.exit(0);
  });
}
`;

test('DSH preflight rejects missing executable, unavailable models, unsupported Codex parameters and unconfirmed isolation', async t => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-dsh-preflight-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const signal = new AbortController().signal;
  const oldBin = process.env.WOMBAT_DSH_BIN;
  const oldProbe = process.env.FAKE_DSH_PROBE_MODE;
  const oldIso = process.env.WOMBAT_DSH_ISOLATION;
  const oldGw = process.env.WOMBAT_DSH_MODEL_GATEWAY;
  t.after(() => {
    if (oldBin === undefined) delete process.env.WOMBAT_DSH_BIN; else process.env.WOMBAT_DSH_BIN = oldBin;
    if (oldProbe === undefined) delete process.env.FAKE_DSH_PROBE_MODE; else process.env.FAKE_DSH_PROBE_MODE = oldProbe;
    if (oldIso === undefined) delete process.env.WOMBAT_DSH_ISOLATION; else process.env.WOMBAT_DSH_ISOLATION = oldIso;
    if (oldGw === undefined) delete process.env.WOMBAT_DSH_MODEL_GATEWAY; else process.env.WOMBAT_DSH_MODEL_GATEWAY = oldGw;
  });

  // Model route and Codex speed validation.
  assert.throws(() => parseDshModelRoute('deepseek-flash'), { code: 'MODEL_PROFILE_UNSUPPORTED' });
  assert.throws(() => validateDshModelSettings({ speed: 'fast' }), { code: 'MODEL_PROFILE_UNSUPPORTED' });

  // Missing executable.
  process.env.WOMBAT_DSH_BIN = path.join(root, 'missing-dsh');
  await assert.rejects(
    dshSessions.bind('workspace-write', path.join(root, 'h0'), root, 'deepseek-official/deepseek-flash', signal),
    { code: 'AGENT_UNAVAILABLE' },
  );

  // Read-only sessions are deferred in phase 1.
  await assert.rejects(
    dshSessions.bind('read-only', path.join(root, 'h-ro'), root, 'deepseek-official/deepseek-flash', signal),
    { code: 'CAPABILITY_UNAVAILABLE' },
  );

  // Factory defaults alone cannot establish model availability.
  const fakeBin = createFakeDsh(root, FAKE_DSH_BODY);
  const modeFile = path.join(root, 'probe-mode.txt');
  process.env.WOMBAT_DSH_BIN = fakeBin;
  writeFileSync(modeFile, 'default_only');
  await assert.rejects(
    dshSessions.bind('workspace-write', path.join(root, 'h1'), root, 'deepseek-official/deepseek-flash', signal),
    { code: 'MODEL_UNAVAILABLE' },
  );

  // Unsupported reasoningEffort.
  writeFileSync(modeFile, 'ok');
  await assert.rejects(
    dshSessions.bind('workspace-write', path.join(root, 'h2'), root, 'deepseek-official/deepseek-flash', signal, { effort: 'extreme' }),
    { code: 'MODEL_PROFILE_UNSUPPORTED' },
  );

  // Missing isolation attestation without fallback sandbox/gateway -> refuses to start!
  delete process.env.WOMBAT_DSH_ISOLATION;
  delete process.env.WOMBAT_DSH_MODEL_GATEWAY;
  writeFileSync(modeFile, 'no_isolation');
  await assert.rejects(
    dshSessions.bind('workspace-write', path.join(root, 'h3'), root, 'deepseek-official/deepseek-flash', signal),
    { code: 'ISOLATION_UNCONFIRMED' },
  );

  // Desktop launcher script wrapper binds the actual target binary and detects drift!
  writeFileSync(modeFile, 'ok');
  const targetBin = createFakeDsh(root, FAKE_DSH_BODY, 'dsh-real');
  const wrapper = path.join(root, 'dsh-desktop-launcher');
  writeFileSync(wrapper, `#!/bin/sh\nexec "${targetBin}" "$@"\n`, { mode: 0o700 });
  chmodSync(wrapper, 0o700);
  process.env.WOMBAT_DSH_BIN = wrapper;
  const binding = await dshSessions.bind('workspace-write', path.join(root, 'h4'), root, 'deepseek-official/deepseek-flash', signal);
  // Modify the underlying target binary behind the unchanged wrapper script -> drift detected!
  writeFileSync(targetBin, readFileSync(targetBin, 'utf8') + '\n// drifted release\n', { mode: 0o700 });
  await assert.rejects(
    dshSessions.open({
      access: 'workspace-write',
      home: path.join(root, 'h5'),
      cwd: root,
      model: 'deepseek-official/deepseek-flash',
      settings: {},
      binding,
      signal,
    }),
    { code: 'CHANGE_CONFLICT' },
  );
});

test('DSH executes three synthetic tasks: baseline without instructions, revision with file/tool ops, and cancellation cleanup plus concurrency', async t => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-dsh-exec-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const fakeBin = createFakeDsh(root, FAKE_DSH_BODY);
  const oldBin = process.env.WOMBAT_DSH_BIN;
  const oldSecret = process.env.PERSONAL_SECRET_SHOULD_NOT_LEAK;
  const oldProbe = process.env.FAKE_DSH_PROBE_MODE;
  process.env.WOMBAT_DSH_BIN = fakeBin;
  process.env.FAKE_DSH_PROBE_MODE = 'ok';
  process.env.PERSONAL_SECRET_SHOULD_NOT_LEAK = 'top-secret';
  t.after(() => {
    if (oldBin === undefined) delete process.env.WOMBAT_DSH_BIN; else process.env.WOMBAT_DSH_BIN = oldBin;
    if (oldSecret === undefined) delete process.env.PERSONAL_SECRET_SHOULD_NOT_LEAK; else process.env.PERSONAL_SECRET_SHOULD_NOT_LEAK = oldSecret;
    if (oldProbe === undefined) delete process.env.FAKE_DSH_PROBE_MODE; else process.env.FAKE_DSH_PROBE_MODE = oldProbe;
  });

  assert.deepEqual(DSH_HEADLESS_ARGS, ['headless', '--json', '--permission-mode', 'workspace-write', '--approval-policy', 'never', '-']);

  const signal = new AbortController().signal;
  const bindHome = path.join(root, 'bind-home');
  mkdirSync(bindHome);
  const binding = await dshSessions.bind('workspace-write', bindHome, root, 'deepseek-official/deepseek-flash', signal, { effort: 'medium' });
  assert.equal(binding.version, '1.4.0');

  // Task 1 (baseline without instructions) + Task 2 (with frozen AGENTS.md revision) run concurrently in isolated copies.
  const cwd1 = path.join(root, 'trial-1');
  const home1 = path.join(root, 'home-1');
  const cwd2 = path.join(root, 'trial-2');
  const home2 = path.join(root, 'home-2');
  mkdirSync(cwd1); mkdirSync(home1); mkdirSync(cwd2); mkdirSync(home2);
  const revisionText = '# Harness Revision\nAlways verify outputs.\n';
  writeFileSync(path.join(cwd2, 'AGENTS.md'), revisionText);

  const [turn1, turn2] = await Promise.all([
    (async () => {
      const s = await dshSessions.open({
        access: 'workspace-write', home: home1, cwd: cwd1,
        model: 'deepseek-official/deepseek-flash', settings: { effort: 'medium' }, binding, signal,
      });
      try {
        const res = await s.send({ text: 'Baseline task' });
        // Session cannot be reused!
        await assert.rejects(s.send({ text: 'Second turn disallowed' }), { code: 'CHANGE_CONFLICT' });
        return res;
      } finally { await s.close(); }
    })(),
    (async () => {
      const s = await dshSessions.open({
        access: 'workspace-write', home: home2, cwd: cwd2,
        model: 'deepseek-official/deepseek-flash', settings: { effort: 'medium' }, binding, signal,
      });
      try { return await s.send({ text: 'Candidate task' }); }
      finally { await s.close(); }
    })(),
  ]);

  assert.equal(turn1.status, 'completed');
  assert.equal(turn1.traceComplete, true);
  assert.deepEqual(turn1.instructionSources, []);
  assert.deepEqual(turn1.actual, { agent: 'dsh', model: 'deepseek-official/deepseek-flash', effort: 'medium' });
  assert.equal(turn1.usage?.status, 'observed');
  assert.equal(turn1.usage?.total, 165);
  assert.doesNotMatch(JSON.stringify(turn1), /PRIVATE_THOUGHT/);

  assert.equal(turn2.status, 'completed');
  assert.equal(turn2.traceComplete, true);
  assert.deepEqual(turn2.instructionSources, [{ path: 'AGENTS.md', sha256: digest(revisionText) }]);
  assert.equal(readFileSync(path.join(cwd2, 'deliverable.txt'), 'utf8'), 'produced-with-revision');
  // Full command output recovered from native .jsonl.zstd record despite stdout truncation!
  assert.match(turn2.details?.commands[0]?.output ?? '', /COMPLETE_NATIVE_OUTPUT_Z+/);
  assert.notEqual(turn1.threadId, turn2.threadId);

  // Task 3: Long output with cancellation & descendant process cleanup.
  const cwd3 = path.join(root, 'trial-3');
  const home3 = path.join(root, 'home-3');
  mkdirSync(cwd3); mkdirSync(home3);
  const cancelController = new AbortController();
  const session3 = await dshSessions.open({
    access: 'workspace-write', home: home3, cwd: cwd3,
    model: 'deepseek-official/deepseek-flash', settings: { effort: 'medium' }, binding, signal: cancelController.signal,
  });
  const sendPromise = session3.send({ text: 'LONG_CANCEL_TASK' });
  const pidFile = path.join(cwd3, 'descendant.pid');
  const deadline = Date.now() + 5000;
  while (!existsSync(pidFile) && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.ok(existsSync(pidFile), 'Expected fake DSH descendant pid file');
  const descendantPid = Number(readFileSync(pidFile, 'utf8').trim());
  cancelController.abort();
  const turn3 = await sendPromise;
  await session3.close();
  assert.equal(turn3.status, 'aborted');
  assert.equal(turn3.traceComplete, false);
  // Wait briefly for process group SIGTERM/SIGKILL and confirm descendant is gone.
  let alive = true;
  for (let i = 0; i < 40; i++) {
    try { process.kill(descendantPid, 0); } catch { alive = false; break; }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(alive, false, 'Descendant process survived cancellation');
});

test('DSH native event fixtures reject session mismatch, sequence gaps, truncated instructions, failed commands and exit-0 failed terminal state', t => {
  const cwd = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-dsh-fixtures-')));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(path.join(cwd, 'AGENTS.md'), 'Expected instructions.');
  const route = parseDshModelRoute('deepseek-official/deepseek-flash');

  // 1. Session ID mismatch.
  const mismatch = verifyDshTurn({
    cwd, exitCode: 0, cancelled: false, timedOut: false, expectedRoute: route,
    stream: parseNdjsonLines([
      JSON.stringify({ type: 'session/start', sessionId: 'sess-a' }),
      JSON.stringify({ type: 'final', sessionId: 'sess-b', reason: { kind: 'completed' } }),
    ]),
  });
  assert.equal(mismatch.status, 'failed');
  assert.equal(mismatch.reason, 'DSH_SESSION_MISMATCH');
  assert.equal(mismatch.traceComplete, false);

  // 2. Exit code zero but final.reason.kind is failed!
  const exitZeroFailed = verifyDshTurn({
    cwd, exitCode: 0, cancelled: false, timedOut: false, expectedRoute: route,
    stream: parseNdjsonLines([
      JSON.stringify({ type: 'session/start', sessionId: 'sess-1' }),
      JSON.stringify({ type: 'final', sessionId: 'sess-1', reason: { kind: 'error' } }),
    ]),
  });
  assert.equal(exitZeroFailed.status, 'failed');
  assert.equal(exitZeroFailed.traceComplete, false);

  // 3. Sequence gap + truncated instructions + failed command exit code.
  const dshHome = path.join(cwd, 'isolated-home');
  mkdirSync(path.join(dshHome, 'sessions'), { recursive: true });
  const rows = [
    { type: 'session', id: 'sess-gap', cwd, isSeeded: false },
    { type: 'agent-instructions', seq: 0, data: { truncated: true, sources: [{ path: 'AGENTS.md', content: 'Expected' }] } },
    // seq 1 skipped -> sequence gap!
    { type: 'model/request', seq: 2, data: { provider: 'deepseek-official', model: 'deepseek-flash' } },
    { type: 'tool/call', seq: 3, data: { callId: 'c1', name: 'shell', arguments: { command: 'false' } } },
    { type: 'tool/result', seq: 4, data: { callId: 'c1', exitCode: 2, output: 'failed' } },
    { type: 'assistant/message', seq: 5, data: { message: { content: 'done' } } },
    { type: 'final', seq: 6, sessionId: 'sess-gap', reason: { kind: 'completed' } },
  ];
  writeFileSync(path.join(dshHome, 'sessions', 'sess-gap.jsonl'), rows.map(r => JSON.stringify(r)).join('\n'));
  const located = locateNativeSession(dshHome, 'sess-gap', cwd);
  assert.ok(located);
  const gapTurn = verifyDshTurn({
    cwd, exitCode: 0, cancelled: false, timedOut: false, expectedRoute: route,
    stream: parseNdjsonLines([
      JSON.stringify({ type: 'session/start', sessionId: 'sess-gap' }),
      JSON.stringify({ type: 'final', sessionId: 'sess-gap', reason: { kind: 'completed' } }),
    ]),
    nativeRecord: located,
  });
  assert.equal(gapTurn.status, 'completed');
  assert.equal(gapTurn.traceComplete, false); // Sequence gap caught!
  assert.equal(gapTurn.instructionSources, undefined); // Truncated instructions stay unconfirmed!
  assert.equal(gapTurn.commands.find(c => c.phase === 'finished')?.exitCode, 2);

  // 4. Missing native session record cannot confirm completion even with exit code 0 and completed stdout final.
  const missingNative = verifyDshTurn({
    cwd, exitCode: 0, cancelled: false, timedOut: false, expectedRoute: route,
    stream: parseNdjsonLines([
      JSON.stringify({ type: 'session/start', sessionId: 'sess-missing' }),
      JSON.stringify({ type: 'final', sessionId: 'sess-missing', reason: { kind: 'completed' } }),
    ]),
  });
  assert.equal(missingNative.status, 'failed');
  assert.equal(missingNative.reason, 'DSH_NATIVE_RECORD_MISSING');
  assert.equal(missingNative.traceComplete, false);

  // 5. Pre-run frozen snapshot prevents in-trial edits from spoofing or breaking instruction load verification.
  const frozen = snapshotFrozenInstructions(cwd);
  writeFileSync(path.join(cwd, 'AGENTS.md'), 'Tampered during trial.');
  const spoofRows = [
    { type: 'session', id: 'sess-spoof', cwd, isSeeded: false },
    { type: 'agent-instructions', seq: 0, data: { truncated: false, sources: [{ path: 'AGENTS.md', content: 'Tampered during trial.' }] } },
    { type: 'model/request', seq: 1, data: { provider: 'deepseek-official', model: 'deepseek-flash' } },
    { type: 'assistant/message', seq: 2, data: { message: { content: 'done' } } },
    { type: 'final', seq: 3, sessionId: 'sess-spoof', reason: { kind: 'completed' } },
  ];
  writeFileSync(path.join(dshHome, 'sessions', 'sess-spoof.jsonl'), spoofRows.map(r => JSON.stringify(r)).join('\n'));
  const spoofTurn = verifyDshTurn({
    cwd, exitCode: 0, cancelled: false, timedOut: false, expectedRoute: route,
    stream: parseNdjsonLines([
      JSON.stringify({ type: 'session/start', sessionId: 'sess-spoof' }),
      JSON.stringify({ type: 'final', sessionId: 'sess-spoof', reason: { kind: 'completed' } }),
    ]),
    nativeRecord: locateNativeSession(dshHome, 'sess-spoof', cwd),
    frozenInstructions: frozen,
  });
  assert.equal(spoofTurn.instructionSources, undefined);

  // 6. Seatbelt profile includes canonical paths and launcher binary directory read allowance.
  const sbHome = path.join(cwd, 'sb-home');
  const sbDsh = path.join(sbHome, 'dsh-home');
  const sbTmp = path.join(sbHome, 'tmp');
  mkdirSync(path.join(sbDsh, 'sessions'), { recursive: true });
  mkdirSync(sbTmp, { recursive: true });
  const profileFile = writeSeatbeltProfile(sbHome, cwd, sbDsh, sbTmp, 18080, [cwd]);
  const profileText = readFileSync(profileFile, 'utf8');
  assert.match(profileText, /remote ip "127\.0\.0\.1:18080"/);
  assert.match(profileText, /\(deny network\*\)/);
});
