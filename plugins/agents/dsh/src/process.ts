import {pathToFileURL} from 'node:url';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { runnerConfig } from './shell.js';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import {CoreError} from '@wombat/runtime/contracts';
import type {ModelList} from '@wombat/workspace/contracts';
import { object, type SessionEvent } from '@wombat/runtime';
import { NativeDiagnostics, stopProcess, parseYamlSafe } from '@wombat/agent-support';
import type { DshModelRoute } from './model.js';
import { parseNdjsonLines, type DshStreamSummary } from './evidence.js';

const MAX_PROBE_BYTES = 256 * 1024;
const MAX_STDOUT_BYTES = 16 * 1024 * 1024;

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
      reject(new CoreError('CANCELLED', 'DSH probe was cancelled.'));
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
      reject(diagnostics.error('AGENT_UNAVAILABLE', 'Failed to launch DSH executable.'));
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
    const onAbort = () => {
      stopProcess(child);
    };
    combined.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > MAX_PROBE_BYTES) {
        stopProcess(child);
        finish(() => reject(new CoreError('OUTPUT_LIMIT', 'DSH probe output exceeded limit.')));
        return;
      }
      stdout += decoder.write(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => diagnostics.write(chunk));
    child.on('error', error => {
      diagnostics.observe(error);
      finish(() => reject(diagnostics.error('AGENT_UNAVAILABLE', 'DSH executable failed to start.')));
    });
    child.on('close', exitCode => {
      if (signal.aborted) {
        finish(() => reject(new CoreError('CANCELLED', 'DSH probe was cancelled.')));
      } else if (timer.aborted) {
        finish(() => reject(new CoreError('AGENT_TIMEOUT', 'DSH probe timed out.')));
      } else {
        finish(() => resolve({ stdout: stdout + decoder.end(), exitCode }));
      }
    });
  });
}

export async function probeDshVersion(
  binary: string,
  env: NodeJS.ProcessEnv,
  cwd: string,
  signal: AbortSignal,
  seatbeltProfile?: string,
): Promise<string> {
  const { stdout, exitCode } = seatbeltProfile
    ? await runSimpleCommand('/usr/bin/sandbox-exec', ['-f', seatbeltProfile, binary, '--version'], cwd, env, signal)
    : await runSimpleCommand(binary, ['--version'], cwd, env, signal);
  if (seatbeltProfile && exitCode !== 0) {
    throw new CoreError('ISOLATION_UNCONFIRMED','Cannot launch the DSH executable under the trial sandbox.');
  }
  if (exitCode !== 0) {
    throw new CoreError('AGENT_UNAVAILABLE', 'DSH version probe failed.');
  }
  const trimmed = stdout.trim();
  if (!trimmed || trimmed.includes('\n') || trimmed.length > 256) {
    throw new CoreError('NATIVE_PROTOCOL_ERROR', 'Unexpected DSH version output.');
  }
  const match = /^(?:(?:dsh|deepseek-harness)(?:-cli)?\s+)?v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)$/.exec(trimmed);
  if (!match?.[1]) {
    throw new CoreError('NATIVE_PROTOCOL_ERROR', 'Unrecognized DSH version format.');
  }
  return match[1];
}

// DSH has no capability-probe subcommand. Check the actual merged profile
// independently of the model listing served by the trusted gateway.
export async function headlessConfig(binary: string, env: NodeJS.ProcessEnv, cwd: string, signal: AbortSignal,
    route?: DshModelRoute, gateway?: URL, effort?: string, socket?: string) {
  const {stdout,exitCode} = await runSimpleCommand(binary, ['headless', '--dump-config'], cwd, env, signal);
  const parsed = parseYamlSafe(stdout, {allowJsTag:true});
  if (exitCode !== 0 || !parsed.ok || !Array.isArray(parsed.value))
    throw new CoreError('NATIVE_PROTOCOL_ERROR','Cannot inspect the DSH Headless profile.');
  const rows: unknown[] = parsed.value;
  const entry = (id: string) => {
    const matches = rows.filter(item => object(item) && item.id === id);
    if (matches.length !== 1 || !object(matches[0])) throw new CoreError('NATIVE_PROTOCOL_ERROR','Missing or ambiguous DSH component.');
    return matches[0];
  };
  const model = entry('agent-default-model');
  const provider = entry('llm-deepseek');
  if (model.name !== '@deepseek-ai/dsh-agent-default-model' || provider.name !== '@deepseek-ai/dsh-llm-deepseek-api-key' ||
      model.disabled || provider.disabled || !object(model.config) || typeof model.config.model !== 'string' ||
      model.config.provider !== (route?.provider??'deepseek-official'))
    throw new CoreError('MODEL_PROFILE_UNSUPPORTED','DSH Headless model provider mismatch.');
  if (route && (model.config.model !== route.model || model.config.provider !== route.provider ||
      model.config.reasoningEffort !== effort || (gateway ? !object(provider.config) || provider.config.baseURL !== gateway.href ||
        provider.config.apiKeyEnv !== 'WOMBAT_LOCAL' : route.provider!=='deepseek-account' ||
        entry('llm-deepseek-account').disabled!==true || entry('wombat-account').disabled===true ||
        entry('wombat-account').name!==pathToFileURL(path.join(env.DSH_HOME!,'wombat-account.mjs')).href ||
        !isDeepStrictEqual(entry('wombat-account').config,{socket:socket+'-model',model:route.model})) ||
      entry('wombat-components').disabled===true ||
      entry('wombat-components').name!==pathToFileURL(path.join(env.DSH_HOME!,'wombat-components.mjs')).href ||
      !isDeepStrictEqual(entry('wombat-components').config,{socket}) ||
      !socket || entry('sandbox').name !== '@deepseek-ai/dsh-sandbox-local' || entry('sandbox').disabled ||
      !isDeepStrictEqual(entry('sandbox').config,runnerConfig(socket)) ||
      ['tool-bash','bash-sandbox','sandbox-policy'].some(id => entry(id).disabled === true || entry(id).name !== '@deepseek-ai/dsh-'+id) ||
      ['session-title-llm','tool-web','credentials','authorization'].some(id => entry(id).disabled !== true)))
    throw new CoreError('ISOLATION_UNCONFIRMED','DSH did not apply the isolated Headless profile.');
  // Native llm-deepseek advertises these four effort levels for the
  // Messages adapter, or just off when thinking is disabled.
  const efforts = object(provider.config) && provider.config.thinking === 'disabled'
    ? ['off'] : ['off','low','high','max'];
  return { rows, efforts };
}

export async function gatewayModels(gateway: URL, signal: AbortSignal, efforts: string[]): Promise<ModelList['models']> {
  const timer = AbortSignal.timeout(8000);
  const controller = new AbortController();
  try {
    const response = await fetch(new URL('/models',gateway), {
      signal: AbortSignal.any([signal,timer,controller.signal]), redirect:'error',
    });
    if (!response.ok || !response.body) throw new Error();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > MAX_PROBE_BYTES) throw new Error();
      chunks.push(chunk);
    }
    const result: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!object(result) || !Array.isArray(result.data)) throw new Error();
    const models: ModelList['models'] = [];
    for (const entry of result.data) {
      if (!object(entry) || typeof entry.id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(entry.id) ||
          entry.available === false || entry.client_requirements !== undefined) continue;
      const model = 'deepseek-official/' + entry.id;
      if (models.some(item => item.model === model)) throw new Error();
      const capabilities = entry.api_capabilities;
      if (!object(capabilities) || !object(capabilities.anthropic_messages)) continue;
      if ([entry.input_modalities,entry.output_modalities].some(m => m !== undefined &&
          (!Array.isArray(m) || !m.includes('text')))) continue;
      models.push({model, efforts, fast:'unsupported'});
    }
    if (models.length > 1024) throw new Error();
    return models;
  } catch {
    if (signal.aborted) throw new CoreError('CANCELLED','DSH model discovery cancelled.');
    throw new CoreError('MODEL_UNAVAILABLE','The trusted DSH gateway did not provide an available model catalog.');
  } finally {
    controller.abort();
  }
}

export interface RunDshHeadlessOptions {
  readonly binary: string;
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly prompt: string;
  readonly signal: AbortSignal;
  readonly seatbeltProfile: string;
  readonly emit: (event: SessionEvent) => void;
}

export interface RunDshHeadlessResult {
  readonly exitCode: number | null;
  readonly cancelled: boolean;
  readonly timedOut: boolean;
  readonly stream: DshStreamSummary;
}

export const DSH_HEADLESS_ARGS = [
  'headless',
  '--json',
  '--permission-mode',
  'workspace-write',
  '--approval-policy',
  'never',
  '-',
] as const;

export function runDshHeadless(options: RunDshHeadlessOptions): Promise<RunDshHeadlessResult> {
  const { binary, cwd, env, prompt, signal, seatbeltProfile, emit } = options;
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      resolve({
        exitCode: null,
        cancelled: true,
        timedOut: signal.reason instanceof Error && signal.reason.name === 'TimeoutError',
        stream: { events: [] },
      });
      return;
    }

    const command = '/usr/bin/sandbox-exec';
    const args = ['-f', seatbeltProfile, binary, ...DSH_HEADLESS_ARGS];

    const diagnostics = new NativeDiagnostics();
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(command, args, {
        cwd,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      });
    } catch (error) {
      diagnostics.observe(error);
      reject(diagnostics.error('AGENT_UNAVAILABLE', 'Failed to launch DSH headless session.'));
      return;
    }

    const decoder = new StringDecoder('utf8');
    const lines: string[] = [];
    let buffer = '';
    let totalBytes = 0;
    let streamOverflow = false;
    let sessionId: string | undefined;

    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      lines.push(trimmed);
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (!object(parsed)) return;
        if (parsed.type === 'session' && typeof parsed.sessionId === 'string') sessionId = parsed.sessionId;
        if ((parsed.type === 'tool_call' || parsed.type === 'tool_result') && typeof parsed.callId === 'string' && sessionId) {
          emit({ threadId: sessionId, turnId: sessionId + '#1', itemId: parsed.callId, kind: 'tool',
            phase: parsed.type === 'tool_call' ? 'started' : 'finished' });
        }
      } catch {
        streamOverflow = true;
      }
    };

    const onAbort = () => {
      stopProcess(child);
    };
    signal.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_STDOUT_BYTES) {
        streamOverflow = true;
        return;
      }
      buffer += decoder.write(chunk);
      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        handleLine(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf('\n');
      }
    });

    child.stderr.on('data', (chunk: Buffer) => diagnostics.write(chunk));

    let settled = false;
    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      fn();
    };

    child.on('error', error => {
      diagnostics.observe(error);
      settle(() => reject(diagnostics.error('AGENT_UNAVAILABLE', 'DSH headless process failed.')));
    });

    child.on('close', exitCode => {
      const tail = buffer + decoder.end();
      if (tail.trim()) handleLine(tail);
      const stream = parseNdjsonLines(lines);
      if (streamOverflow) stream.truncated = true;
      const timedOut = Boolean(signal.aborted && signal.reason instanceof Error && signal.reason.name === 'TimeoutError');
      const cancelled = Boolean(signal.aborted && !timedOut);
      settle(() => resolve({ exitCode, cancelled, timedOut, stream }));
    });

    child.stdin.on('error', () => {
      // Child may exit before consuming stdin; close handler reports exit code.
    });
    child.stdin.end(prompt);
  });
}
