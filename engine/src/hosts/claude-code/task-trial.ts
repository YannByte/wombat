import { nativeUsage } from '../../infra/trial-usage.js';
import { isUtf8 } from 'node:buffer';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CoreError } from '@wombat/protocol';
import { stopProcess } from '../../infra/process.js';
import { digest, readRegularBytes } from '../../infra/workspace-files.js';
import { object } from '../../infra/workspace-inventory.js';
import { launcherDigest } from '../launcher.js';
import type { TaskEvaluationHost, TaskHostBinding } from '../ports.js';
import { claudeStatic } from './static.js';

const flags = ['--bare', '--print', '--no-session-persistence', '--disable-slash-commands', '--tools', '',
  '--setting-sources', '', '--strict-mcp-config', '--permission-mode', 'dontAsk', '--verbose', '--output-format', 'stream-json'];
const invalid = () => new CoreError('ISOLATION_UNCONFIRMED', 'The text-only Claude Code session could not be verified.');
const unavailable = () => new CoreError('CLAUDE_UNAVAILABLE', 'Claude Code could not start the isolated text session.');
const limit = () => new CoreError('OUTPUT_LIMIT', 'The Claude Code session exceeded its text budget.');

function binaryPath() {
  const chosen = process.env.WOMBAT_CLAUDE_BIN;
  if (chosen && path.isAbsolute(chosen) && existsSync(chosen)) return realpathSync(chosen);
  if (!chosen) {
    for (const dir of (process.env.PATH ?? '').split(path.delimiter).filter(path.isAbsolute)) {
      const file = path.join(dir, process.platform === 'win32' ? 'claude.exe' : 'claude');
      if (existsSync(file)) return realpathSync(file);
    }
  }
  throw unavailable();
}

function provider() {
  const url = process.env.ANTHROPIC_BASE_URL ?? 'https://api.anthropic.com';
  if (!/^https:\/\/[A-Za-z0-9.-]+(?::\d+)?(?:\/[A-Za-z0-9._/-]*)?$/.test(url) &&
      !/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) throw unavailable();
  return url;
}

async function invoke(binary: string, home: string, cwd: string, args: string[], input: string, signal: AbortSignal) {
  if (signal.aborted) throw new CoreError('CANCELLED', 'Claude Code invocation cancelled.');
  const env: NodeJS.ProcessEnv = { HOME: home, USERPROFILE: home, TMPDIR: home, TEMP: home, TMP: home,
    CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', ANTHROPIC_BASE_URL: provider() };
  for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'LANG', 'LC_ALL', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  if (input) env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
  return new Promise<string>((resolve, reject) => {
    const script = /\.[cm]?js$/.test(binary);
    const child = spawn(script ? process.execPath : binary, script ? [binary, ...args] : args,
      { env, cwd, stdio: ['pipe','pipe','pipe'], detached: process.platform !== 'win32', windowsHide: true });
    let error: CoreError | undefined, bytes = 0;
    const chunks: Buffer[] = [];
    const fail = (cause: CoreError) => { error ??= cause; stopProcess(child); };
    const cancel = () => fail(new CoreError('CANCELLED', 'Claude Code invocation cancelled.'));
    const collect = (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > 2 * 1024 * 1024) fail(limit());
      return !error;
    };
    child.stdout.on('data', (chunk: Buffer) => { if (collect(chunk)) chunks.push(chunk); });
    child.stderr.on('data', collect);
    child.once('error', () => fail(unavailable()));
    child.stdin.once('error', () => fail(unavailable()));
    child.once('close', code => {
      signal.removeEventListener('abort', cancel);
      if (error || code !== 0) reject(error ?? unavailable());
      else resolve(Buffer.concat(chunks).toString('utf8').trim());
    });
    signal.addEventListener('abort', cancel, { once: true });
    child.stdin.end(input);
  });
}

const inputLimit = 256 * 1024;

// Measure exactly what the executor sends, including JSON escapes, the task and the selected revision.
function taskInput(task: string, inputs: readonly { path: string; bytes: Buffer }[]) {
  if (inputs.some(({ bytes }) => bytes.length > inputLimit || bytes.includes(0) || !isUtf8(bytes))) return;
  const files = inputs.map(({ path, bytes }) => ({ path, text: bytes.toString('utf8') }))
    .sort((a,b) => a.path.localeCompare(b.path));
  const input = JSON.stringify({ task, files,
    instruction: 'Perform the task using the supplied workspace text. Return only the requested text deliverable.' });
  return Buffer.byteLength(input) <= inputLimit ? input : undefined;
}

async function answer(home: string, model: string, binding: TaskHostBinding, input: string, signal: AbortSignal) {
  if (Buffer.byteLength(input) > inputLimit) throw limit();
  const cwd = path.join(home, 'empty');
  mkdirSync(cwd, { mode: 0o700 });
  const sessionId = randomUUID();
  const output = await invoke(binding.binary, home, cwd, [...flags,'--model',model,'--session-id',sessionId],input,signal);
  let rows: unknown[];
  try { rows = output.split(/\r?\n/).map(line => JSON.parse(line)); } catch { throw invalid(); }
  const init = rows[0], terminal = rows.at(-1);
  if (!object(init) || init.type !== 'system' || init.subtype !== 'init' || init.model !== model ||
      init.claude_code_version !== binding.version || init.cwd !== cwd || init.permissionMode !== 'dontAsk' ||
      !['tools','mcp_servers','skills','plugins','slash_commands'].every(key => Array.isArray(init[key]) && !init[key].length) ||
      !rows.every(row => object(row) && row.session_id === sessionId) ||
      !object(terminal) || terminal.type !== 'result' || terminal.subtype !== 'success' || terminal.is_error !== false ||
      terminal.num_turns !== 1 || terminal.stop_reason !== 'end_turn' || typeof terminal.result !== 'string' ||
      !terminal.result.trim() || Buffer.byteLength(terminal.result) > 65536) throw invalid();
  const text: string[] = [];
  for (const row of rows.slice(1,-1)) {
    if (!object(row) || row.type !== 'assistant' || !object(row.message) || row.message.model !== model ||
        !Array.isArray(row.message.content)) throw invalid();
    for (const part of row.message.content) {
      if (!object(part)) throw invalid();
      if (part.type === 'text' && typeof part.text === 'string') text.push(part.text);
      else if (part.type !== 'thinking' && part.type !== 'redacted_thinking') throw invalid();
    }
  }
  if (text.join('') !== terminal.result || signal.aborted) throw invalid();
  return { text: terminal.result, sessionId, usage:nativeUsage(terminal.usage) };
}

export const claudeTaskEvaluation: TaskEvaluationHost = {
  acceptsInput: (prompt, files) => taskInput(prompt, files) !== undefined,
  prepare() { /* Bare mode uses a fresh home without project configuration. */ },
  async bind(home, cwd, model, signal) {
    if (!process.env.ANTHROPIC_API_KEY || !/^claude-[a-z0-9.-]+$/.test(model)) throw unavailable();
    const binary = binaryPath();
    const version = (await invoke(binary, home, cwd, ['--bare','--version'], '', signal)).match(/^(\S+) \(Claude Code\)$/)?.[1];
    if (!version || !claudeStatic.supportedVersion.test(version)) throw invalid();
    const isolation = digest(JSON.stringify(['claude-text-v1', flags, process.platform, process.arch, provider(),
      binary, await launcherDigest(binary, signal)]));
    return { binary, version, isolation };
  },
  async advise(home, _cwd, model, binding, prompt, signal) {
    return answer(home, model, binding, prompt, signal);
  },
  async execute(home, cwd, model, binding, prompt, signal) {
    // Send the approved snapshot as data. The host process runs in a separate, empty directory with no tools.
    const files = readdirSync(cwd, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => {
      const file = path.join(entry.parentPath, entry.name);
      return { path: path.relative(cwd, file).split(path.sep).join('/'), bytes: readRegularBytes(file, inputLimit).bytes };
    });
    const input = taskInput(prompt, files);
    if (!input) throw limit();
    const response = await answer(home, model, binding, input, signal);
    writeFileSync(path.join(cwd, 'answer.txt'), response.text, { mode: 0o600, flag: 'wx' });
    return { status: 'completed', usage:response.usage, threadId: response.sessionId, commands: [], traceComplete: false };
  },
};
