import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { CoreError } from '@wombat/runtime/contracts';
import { launcherDigest, resolveExecutable } from '@wombat/agent-support';

export interface DshLauncherBinding {
  readonly binary: string;
  readonly launcherSha256: string;
  readonly archive?: string;
  readonly archiveSha256?: string;
  readonly targetBinary?: string;
  readonly targetSha256?: string;
}

export const desktopDsh = '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh';

export function resolveDshExecutable(explicit = process.env.WOMBAT_DSH_BIN): string {
  const useDesktop=process.platform==='darwin' && !process.env.WOMBAT_DSH_MODEL_GATEWAY && existsSync(desktopDsh);
  const selected = explicit?.trim() || (useDesktop?desktopDsh:'dsh');
  const found = resolveExecutable(selected) ?? (!explicit && process.platform==='darwin' ? resolveExecutable(desktopDsh) : undefined);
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
  try {
    const stat = lstatSync(binary);
    if (!stat.isFile() || stat.size === 0 || stat.size > 64 * 1024) return undefined;
    const raw = readFileSync(binary);
    if (raw[0] !== 0x23 || raw[1] !== 0x21) return undefined; // Must start with "#!"
    const text = raw.toString('utf8');
    const dir = path.dirname(binary);
    if (text.includes('ELECTRON_RUN_AS_NODE=1 exec "$executable"') &&
        text.includes('$resources/app.asar/dsh/') && text.includes('$resources/../MacOS/DeepSeek Harness')) {
      return realpathSync(path.resolve(dir, '../../../../MacOS/DeepSeek Harness'));
    }
    // Match explicit exec "<path>" or exec '<path>' or exec <abs-path>
    const patterns = [
      /(?:^|\n)\s*exec\s+"([^"\n]+)"/,
      /(?:^|\n)\s*exec\s+'([^'\n]+)'/,
      /(?:^|\n)\s*exec\s+(\/[^\s"'`;|&]+)/,
    ];
    for (const pattern of patterns) {
      const match = pattern.exec(text);
      if (!match?.[1]) continue;
      let candidate = match[1].trim();
      candidate = candidate.replace(/\$(?:\{DIR\}|DIR|\{SCRIPT_DIR\}|SCRIPT_DIR)/g, dir);
      if (!path.isAbsolute(candidate) || candidate.includes('$')) continue;
      if (existsSync(candidate)) {
        const resolved = realpathSync(candidate);
        if (resolved !== binary) return resolved;
      }
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export async function inspectDshLauncher(binary: string, signal: AbortSignal): Promise<DshLauncherBinding> {
  const launcherSha256 = await launcherDigest(binary, signal);
  const targetBinary = extractLauncherTarget(binary);
  const targetSha256 = targetBinary ? await launcherDigest(targetBinary, signal) : undefined;
  const archive = targetBinary?.endsWith('/MacOS/DeepSeek Harness')
    ? realpathSync(path.resolve(path.dirname(targetBinary), '../Resources/app.asar')) : undefined;
  if (!targetBinary && lstatSync(binary).size < 64 * 1024 && readFileSync(binary).subarray(0,2).toString() === '#!') {
    throw new CoreError('AGENT_UNAVAILABLE', 'Cannot bind the executable behind this DSH launcher.');
  }
  return { binary, launcherSha256, targetBinary, targetSha256, archive,
    archiveSha256: archive ? await launcherDigest(archive, signal) : undefined };
}
