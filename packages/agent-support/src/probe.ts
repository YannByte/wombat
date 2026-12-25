import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { CoreError } from '@wombat/runtime/contracts';
import { NativeDiagnostics } from './local-access.js';
import { stopProcess } from './process.js';

const MAX_PROBE_BYTES = 256 * 1024;
export function probeCommand(
  label: string,
  command: string,
  args: readonly string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
  timeoutMs = 15000,
): Promise<{ stdout: string; exitCode: number | null }> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new CoreError('CANCELLED', label + ' probe was cancelled.'));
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
      reject(diagnostics.error('AGENT_UNAVAILABLE', 'Failed to launch ' + label + '.'));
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

        return;
      }
      stdout += decoder.write(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => diagnostics.write(chunk));
    child.on('error', (error) => {
      diagnostics.observe(error);
      finish(() => reject(diagnostics.error('AGENT_UNAVAILABLE', label + ' failed to start.')));
    });
    child.on('close', (exitCode) => {
      if (bytes > MAX_PROBE_BYTES)
        finish(() => reject(new CoreError('OUTPUT_LIMIT', label + ' probe output exceeded limit.')));
      else if (signal.aborted)
        finish(() => reject(new CoreError('CANCELLED', label + ' probe was cancelled.')));
      else if (timer.aborted)
        finish(() => reject(new CoreError('AGENT_TIMEOUT', label + ' probe timed out.')));
      else finish(() => resolve({ stdout: stdout + decoder.end(), exitCode }));
    });
  });
}
