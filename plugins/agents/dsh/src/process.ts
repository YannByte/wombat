import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { CoreError, type ModelList } from '@wombat/protocol/contracts';
import { object, type SessionEvent } from '@wombat/runtime';
import { NativeDiagnostics, stopProcess } from '@wombat/agent-support';
import type { DshNativeAttestation } from './isolation.js';
import type { DshModelRoute } from './model.js';
import { parseNdjsonLines, type DshStreamSummary } from './evidence.js';

const MAX_PROBE_BYTES = 256 * 1024;
const MAX_STDOUT_BYTES = 16 * 1024 * 1024;

function runSimpleCommand(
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
      stdout += chunk.toString('utf8');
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
        finish(() => resolve({ stdout, exitCode }));
      }
    });
  });
}

export async function probeDshVersion(
  binary: string,
  env: NodeJS.ProcessEnv,
  cwd: string,
  signal: AbortSignal,
): Promise<string> {
  const { stdout, exitCode } = await runSimpleCommand(binary, ['--version'], cwd, env, signal);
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

export interface DshProbeModelEntry {
  readonly provider: string;
  readonly model: string;
  readonly available: boolean;
  readonly reasoningEfforts: readonly string[];
  readonly default?: boolean;
}

export interface DshProbeResult {
  readonly models: DshProbeModelEntry[];
  readonly isolation?: DshNativeAttestation;
}

function parseProbeModels(raw: unknown): DshProbeResult {
  if (!object(raw)) {
    throw new CoreError('NATIVE_PROTOCOL_ERROR', 'DSH capability probe returned non-object JSON.');
  }
  const list = Array.isArray(raw.models) ? raw.models : [];
  const models: DshProbeModelEntry[] = [];
  for (const item of list) {
    if (!object(item)) continue;
    const provider = typeof item.provider === 'string' ? item.provider.trim() : '';
    const model = typeof item.model === 'string' ? item.model.trim() : typeof item.id === 'string' ? item.id.trim() : '';
    if (!provider || !model) continue;
    // Factory defaults alone cannot establish availability; require explicit available === true.
    const available = item.available === true;
    const rawEfforts = Array.isArray(item.reasoningEfforts)
      ? item.reasoningEfforts
      : Array.isArray(item.supportedReasoningEfforts)
        ? item.supportedReasoningEfforts
        : [];
    const reasoningEfforts = rawEfforts
      .map(entry => (typeof entry === 'string' ? entry : object(entry) && typeof entry.reasoningEffort === 'string' ? entry.reasoningEffort : undefined))
      .filter((value): value is string => Boolean(value));
    models.push({ provider, model, available, reasoningEfforts, default: item.default === true });
  }
  const iso = object(raw.isolation) ? raw.isolation : undefined;
  const isolation: DshNativeAttestation | undefined = iso
    ? {
        networkDisabled: iso.networkDisabled === true,
        credentialsIsolated: iso.credentialsIsolated === true,
        workspaceOnly: iso.workspaceOnly === true,
        toolsFingerprint: typeof iso.toolsFingerprint === 'string' ? iso.toolsFingerprint : undefined,
      }
    : undefined;
  return { models, isolation };
}

export async function probeDshCapabilities(
  binary: string,
  env: NodeJS.ProcessEnv,
  cwd: string,
  signal: AbortSignal,
): Promise<DshProbeResult> {
  const { stdout, exitCode } = await runSimpleCommand(binary, ['headless', '--json', '--probe'], cwd, env, signal);
  if (exitCode !== 0) {
    throw new CoreError('MODEL_UNAVAILABLE', 'DSH capability probe failed.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout.trim());
  } catch {
    throw new CoreError('NATIVE_PROTOCOL_ERROR', 'DSH capability probe returned invalid JSON.');
  }
  return parseProbeModels(parsed);
}

export function verifyDshRouteAvailable(
  probe: DshProbeResult,
  route: DshModelRoute,
  reasoningEffort?: string,
): void {
  const matched = probe.models.find(item => item.provider === route.provider && item.model === route.model);
  if (!matched || !matched.available) {
    throw new CoreError(
      'MODEL_UNAVAILABLE',
      `Requested DSH model route "${route.canonical}" is not confirmed available.`,
    );
  }
  if (reasoningEffort !== undefined && !matched.reasoningEfforts.includes(reasoningEffort)) {
    throw new CoreError(
      'MODEL_PROFILE_UNSUPPORTED',
      `Requested DSH reasoningEffort "${reasoningEffort}" is not supported by "${route.canonical}".`,
    );
  }
}

export function toPublicDshModels(probe: DshProbeResult): ModelList['models'] {
  return probe.models
    .filter(item => item.available)
    .map(item => ({
      model: `${item.provider}/${item.model}`,
      ...(item.default ? { default: true } : {}),
      efforts: [...item.reasoningEfforts],
      fast: 'unsupported' as const,
    }));
}

export interface RunDshHeadlessOptions {
  readonly binary: string;
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly prompt: string;
  readonly signal: AbortSignal;
  readonly seatbeltProfile?: string;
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

    const command = seatbeltProfile ? '/usr/bin/sandbox-exec' : binary;
    const args = seatbeltProfile
      ? ['-f', seatbeltProfile, binary, ...DSH_HEADLESS_ARGS]
      : [...DSH_HEADLESS_ARGS];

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
        const data = object(parsed.data) ? parsed.data : {};
        if (!sessionId && typeof (parsed.sessionId ?? parsed.id ?? data.sessionId ?? data.id) === 'string') {
          sessionId = String(parsed.sessionId ?? parsed.id ?? data.sessionId ?? data.id);
        }
        if (parsed.type === 'tool/call') {
          const callId = typeof data.callId === 'string' ? data.callId : typeof parsed.callId === 'string' ? parsed.callId : 'tool';
          emit({ threadId: sessionId ?? '', turnId: sessionId ? `${sessionId}#1` : '', itemId: callId, kind: 'tool', phase: 'started' });
        } else if (parsed.type === 'tool/result') {
          const msg = object(data.message) ? data.message : {};
          const source = object(msg.source) ? msg.source : {};
          const callId = typeof data.callId === 'string' ? data.callId : typeof source.callId === 'string' ? source.callId : 'tool';
          emit({ threadId: sessionId ?? '', turnId: sessionId ? `${sessionId}#1` : '', itemId: callId, kind: 'tool', phase: 'finished' });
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
