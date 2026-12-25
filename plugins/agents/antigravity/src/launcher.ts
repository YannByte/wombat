import { CoreError } from '@wombat/runtime/contracts';
import { bindLauncher, launcherTarget, resolveExecutable, type LauncherBinding } from '@wombat/agent-support';

export type AntigravityLauncherBinding = LauncherBinding;
export function resolveAntigravityExecutable(explicit = process.env.WOMBAT_ANTIGRAVITY_BIN): string {
  const selected = explicit?.trim() || 'agy';
  const found = resolveExecutable(selected);
  if (!found) {
    throw new CoreError('AGENT_UNAVAILABLE', 'Antigravity CLI (agy) executable was not found.');
  }
  return found;
}

export function extractAntigravityLauncherTarget(binary: string) {
  return launcherTarget(binary);
}

export function inspectAntigravityLauncher(
  binary: string,
  signal: AbortSignal,
): Promise<AntigravityLauncherBinding> {
  return bindLauncher(binary, signal, extractAntigravityLauncherTarget);
}
