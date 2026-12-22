import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import {CoreError} from '@wombat/runtime/contracts';
import type {ModelList} from '@wombat/workspace/contracts';
import { object, type SessionEvent } from '@wombat/runtime';
import { NativeDiagnostics, stopProcess } from '@wombat/agent-support';
import { ANTIGRAVITY_EFFORTS, type AntigravityEffort } from './model.js';
import type { AntigravityAccess, AntigravityAuthMode } from './isolation.js';
import { parseAntigravityNdjson, type AntigravityStreamSummary } from './evidence.js';

const MAX_PROBE_BYTES = 256 * 1024;
const MAX_STDOUT_BYTES = 16 * 1024 * 1024;

export const ANTIGRAVITY_FORBIDDEN_FLAGS = new Set([
  '--dangerously-skip-permissions',
  '--continue',
  '-c',
  '--conversation',
  '-r',
  '--resume',
]);

export function buildAntigravityArgs(options: {
  model: string;
  effort?: AntigravityEffort;
  access: AntigravityAccess;
  settingsPath: string;
  jsonSchema?: string;
}): string[] {
  const args = [
    '-p',
    '--output-format', 'stream-json',
    '--model', options.model,
    ...(options.effort ? ['--effort', options.effort] : []),
    '--sandbox',
    '--settings', options.settingsPath,
    '--mode', options.access === 'read-only' ? 'plan' : 'auto',
    ...(options.jsonSchema ? ['--json-schema', options.jsonSchema] : []),
  ];
  for (const arg of args) {
    if (ANTIGRAVITY_FORBIDDEN_FLAGS.has(arg)) {
      throw new CoreError('ISOLATION_UNCONFIRMED', `Forbidden Antigravity CLI flag: ${arg}`);
    }
  }
  return args;
}

export function runSimpleCommand(
  command: string,
  args: readonly string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
  timeoutMs = 15000,
): Promise<{ stdout: string; exitCode: number | null }> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new CoreError('CANCELLED', 'Antigravity probe was cancelled.'));
      return;
    }
    const timer = AbortSignal.timeout(timeoutMs);
    const combined = AbortSignal.any([signal, timer]);
    const diagnostics = new NativeDiagnostics();
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(command, [...args], {
        cwd,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      });
    } catch (error) {
      diagnostics.observe(error);
      reject(diagnostics.error('AGENT_UNAVAILABLE', 'Failed to launch Antigravity CLI (agy).'));
      return;
    }
    child.stdin.end();
    const decoder = new StringDecoder('utf8');
    let stdout = '';
    let bytes = 0;
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      combined.removeEventListener('abort', onAbort);
      fn();
    };
    const onAbort = () => { stopProcess(child); };
    combined.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > MAX_PROBE_BYTES) {
        stopProcess(child);
        finish(() => reject(new CoreError('OUTPUT_LIMIT', 'Antigravity probe output exceeded limit.')));
        return;
      }
      stdout += decoder.write(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => diagnostics.write(chunk));
    child.on('error', error => {
      diagnostics.observe(error);
      finish(() => reject(diagnostics.error('AGENT_UNAVAILABLE', 'Antigravity CLI (agy) failed to start.')));
    });
    child.on('close', exitCode => {
      if (signal.aborted) finish(() => reject(new CoreError('CANCELLED', 'Antigravity probe was cancelled.')));
      else if (timer.aborted) finish(() => reject(new CoreError('AGENT_TIMEOUT', 'Antigravity probe timed out.')));
      else finish(() => resolve({ stdout: stdout + decoder.end(), exitCode }));
    });
  });
}

export async function probeAntigravityVersion(
  binary: string,
  env: NodeJS.ProcessEnv,
  cwd: string,
  signal: AbortSignal,
): Promise<string> {
  const { stdout, exitCode } = await runSimpleCommand(binary, ['--version'], cwd, env, signal);
  if (exitCode !== 0) {
    throw new CoreError('AGENT_UNAVAILABLE', 'Antigravity CLI version probe failed.');
  }
  const trimmed = stdout.trim();
  if (!trimmed || trimmed.includes('\n') || trimmed.length > 256) {
    throw new CoreError('NATIVE_PROTOCOL_ERROR', 'Unexpected Antigravity version output.');
  }
  const match = /^(?:(?:agy|antigravity)(?:-cli)?\s+)?v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)$/.exec(trimmed);
  if (!match?.[1]) {
    throw new CoreError('NATIVE_PROTOCOL_ERROR', 'Unrecognized Antigravity version format.');
  }
  return match[1];
}

export type AntigravityLoginState = 'signed_in' | 'signed_out' | 'api_key' | 'gateway' | 'unknown';

export async function probeAntigravityLogin(
  binary: string,
  env: NodeJS.ProcessEnv,
  cwd: string,
  signal: AbortSignal,
  authMode: AntigravityAuthMode,
): Promise<AntigravityLoginState> {
  if (authMode === 'gateway') return 'gateway';
  if (authMode === 'api_key') return 'api_key';
  const { exitCode } = await runSimpleCommand(binary, ['login', '--status'], cwd, env, signal);
  if (exitCode === 0) return 'signed_in';
  if (exitCode === 1) return 'signed_out';
  return 'unknown';
}

export function parseAntigravityModelsOutput(stdout: string): ModelList['models'] {
  const trimmed = stdout.trim();
  if (!trimmed) return [];
  const efforts = [...ANTIGRAVITY_EFFORTS];
  const models: ModelList['models'] = [];
  const seen = new Set<string>();
  const add = (id: string, itemEfforts?: string[]) => {
    const clean = id.trim();
    if (!clean || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(clean) || seen.has(clean)) return;
    seen.add(clean);
    models.push({
      model: clean,
      efforts: itemEfforts?.length ? itemEfforts : efforts,
      fast: 'unsupported',
    });
  };

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      const list = Array.isArray(parsed)
        ? parsed
        : object(parsed) && Array.isArray(parsed.models)
          ? parsed.models
          : object(parsed) && Array.isArray(parsed.data)
            ? parsed.data
            : [];
      for (const item of list) {
        if (typeof item === 'string') {
          add(item);
        } else if (object(item)) {
          const id = typeof item.id === 'string'
            ? item.id
            : typeof item.model === 'string'
              ? item.model
              : typeof item.name === 'string'
                ? item.name
                : undefined;
          if (!id) continue;
          const itemEfforts = Array.isArray(item.efforts)
            ? item.efforts.filter((e): e is string => typeof e === 'string')
            : undefined;
          add(id, itemEfforts);
        }
      }
      return models;
    } catch {
      // Fall through to line parsing.
    }
  }

  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || /^[-=]+$/.test(line) || /^(?:available\s+models|model\b|name\b)/i.test(line)) continue;
    const cleaned = line.replace(/^[*•-]\s+/, '').replace(/\(default\)/gi, '').trim();
    const first = cleaned.split(/\s+/)[0];
    if (!first) continue;
    add(first);
  }
  return models;
}

export async function probeAntigravityModels(
  binary: string,
  env: NodeJS.ProcessEnv,
  cwd: string,
  signal: AbortSignal,
): Promise<ModelList['models']> {
  const { stdout, exitCode } = await runSimpleCommand(binary, ['models'], cwd, env, signal);
  if (exitCode !== 0) {
    throw new CoreError('MODEL_UNAVAILABLE', 'Antigravity model discovery failed.');
  }
  const models = parseAntigravityModelsOutput(stdout);
  if (!models.length) {
    throw new CoreError('MODEL_UNAVAILABLE', 'Antigravity returned no usable models.');
  }
  return models;
}

export async function runAntigravityHeadless(options: {
  binary: string;
  args: readonly string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  prompt: string;
  signal: AbortSignal;
  emit: (event: SessionEvent) => void;
}): Promise<{
  exitCode: number | null;
  stream: AntigravityStreamSummary;
  aborted: boolean;
}> {
  return new Promise((resolve, reject) => {
    if (options.signal.aborted) {
      reject(new CoreError('CANCELLED', 'Antigravity session was cancelled.'));
      return;
    }
    const diagnostics = new NativeDiagnostics();
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(options.binary, [...options.args], {
        cwd: options.cwd,
        env: options.env,
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      });
    } catch (error) {
      diagnostics.observe(error);
      reject(diagnostics.error('AGENT_UNAVAILABLE', 'Failed to launch Antigravity CLI (agy).'));
      return;
    }

    const decoder = new StringDecoder('utf8');
    let buffered = '';
    let bytes = 0;
    let outputExceeded = false;
    const lines: string[] = [];
    let threadId = 'antigravity';
    let stepCounter = 0;
    let settled = false;

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      options.signal.removeEventListener('abort', onAbort);
      fn();
    };
    const onAbort = () => { stopProcess(child); };
    options.signal.addEventListener('abort', onAbort, { once: true });

    const handleLine = (line: string) => {
      if (!line.trim()) return;
      lines.push(line);
      try {
        const parsed: unknown = JSON.parse(line);
        if (!object(parsed)) return;
        const cid = typeof parsed.conversation_id === 'string'
          ? parsed.conversation_id
          : typeof parsed.conversationId === 'string'
            ? parsed.conversationId
            : undefined;
        if (cid) threadId = cid;
        if (parsed.type === 'step_update') {
          const itemId = typeof parsed.step_id === 'string'
            ? parsed.step_id
            : `step-${++stepCounter}`;
          const kind = typeof parsed.step_type === 'string' ? parsed.step_type : 'step';
          const phase = parsed.phase === 'started' ? 'started' : 'finished';
          options.emit({ threadId, turnId: threadId, itemId, kind, phase });
        }
      } catch {
        // Malformed NDJSON is recorded by parseAntigravityNdjson.
      }
    };

    child.stdout.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > MAX_STDOUT_BYTES) {
        outputExceeded = true;
        stopProcess(child);
        return;
      }
      buffered += decoder.write(chunk);
      let idx = buffered.indexOf('\n');
      while (idx !== -1) {
        handleLine(buffered.slice(0, idx));
        buffered = buffered.slice(idx + 1);
        idx = buffered.indexOf('\n');
      }
    });
    child.stderr.on('data', (chunk: Buffer) => diagnostics.write(chunk));
    child.on('error', error => {
      diagnostics.observe(error);
      finish(() => reject(diagnostics.error('AGENT_UNAVAILABLE', 'Antigravity CLI (agy) failed during execution.')));
    });
    child.on('close', exitCode => {
      buffered += decoder.end();
      if (buffered.trim()) handleLine(buffered);
      const stream = parseAntigravityNdjson(lines);
      if (outputExceeded) stream.truncated = true;
      finish(() => resolve({
        exitCode,
        stream,
        aborted: options.signal.aborted,
      }));
    });

    child.stdin.on('error', () => {
      // Child may exit before consuming stdin; close handler reports the outcome.
    });
    child.stdin.end(options.prompt + '\n');
  });
}
