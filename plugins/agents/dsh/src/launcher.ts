import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { CoreError } from '@wombat/runtime/contracts';
import {
  bindLauncher,
  launcherTarget,
  launcherDigest,
  resolveExecutable,
  type LauncherBinding,
} from '@wombat/agent-support';

export interface DshLauncherBinding extends LauncherBinding {
  readonly archive?: string;
  readonly archiveSha256?: string;
}

export const desktopDsh = '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh';

export function resolveDshExecutable(explicit = process.env.WOMBAT_DSH_BIN): string {
  const useDesktop =
    process.platform === 'darwin' && !process.env.WOMBAT_DSH_MODEL_GATEWAY && existsSync(desktopDsh);
  const selected = explicit?.trim() || (useDesktop ? desktopDsh : 'dsh');
  const found =
    resolveExecutable(selected) ??
    (!explicit && process.platform === 'darwin' ? resolveExecutable(desktopDsh) : undefined);
  if (!found) {
    throw new CoreError('AGENT_UNAVAILABLE', 'DSH executable was not found.');
  }
  return found;
}

/**
 * Inspect a launcher script (such as a macOS desktop wrapper) to locate the
 * underlying executable it invokes so release drift cannot hide behind an
 * unchanged wrapper script.
 */
export function extractLauncherTarget(binary: string): string | undefined {
  return launcherTarget(binary, (text, dir) => {
    if (
      text.includes('ELECTRON_RUN_AS_NODE=1 exec "$executable"') &&
      text.includes('$resources/app.asar/dsh/') &&
      text.includes('$resources/../MacOS/DeepSeek Harness')
    ) {
      return path.resolve(dir, '../../../../MacOS/DeepSeek Harness');
    }
  });
}

export async function inspectDshLauncher(binary: string, signal: AbortSignal): Promise<DshLauncherBinding> {
  const binding = await bindLauncher(binary, signal, extractLauncherTarget);
  const { targetBinary } = binding;
  const archive = targetBinary?.endsWith('/MacOS/DeepSeek Harness')
    ? realpathSync(path.resolve(path.dirname(targetBinary), '../Resources/app.asar'))
    : undefined;
  if (
    !targetBinary &&
    lstatSync(binary).size < 64 * 1024 &&
    readFileSync(binary).subarray(0, 2).toString() === '#!'
  ) {
    throw new CoreError('AGENT_UNAVAILABLE', 'Cannot bind the executable behind this DSH launcher.');
  }
  return { ...binding, archive, archiveSha256: archive ? await launcherDigest(archive, signal) : undefined };
}
