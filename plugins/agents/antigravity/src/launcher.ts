import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { CoreError } from '@wombat/runtime/contracts';
import { launcherDigest, resolveExecutable } from '@wombat/agent-support';

export interface AntigravityLauncherBinding {
  readonly binary: string;
  readonly launcherSha256: string;
  readonly targetBinary?: string;
  readonly targetSha256?: string;
}

export function resolveAntigravityExecutable(explicit = process.env.WOMBAT_ANTIGRAVITY_BIN): string {
  const selected = explicit?.trim() || 'agy';
  const found = resolveExecutable(selected);
  if (!found) {
    throw new CoreError('AGENT_UNAVAILABLE', 'Antigravity CLI (agy) executable was not found.');
  }
  return found;
}

export function extractAntigravityLauncherTarget(binary: string): string | undefined {
  try {
    const stat = lstatSync(binary);
    if (!stat.isFile() || stat.size === 0 || stat.size > 64 * 1024) return undefined;
    const raw = readFileSync(binary);
    if (raw[0] !== 0x23 || raw[1] !== 0x21) return undefined;
    const text = raw.toString('utf8');
    const dir = path.dirname(binary);
    const patterns = [
      /(?:^|\n)\s*exec\s+"([^"\n]+)"/,
      /(?:^|\n)\s*exec\s+'([^'\n]+)'/,
      /(?:^|\n)\s*exec\s+(\/[^\s"'`;|&]+)/,
    ];
    for (const pattern of patterns) {
      const match = pattern.exec(text);
      if (!match?.[1]) continue;
      const candidate = match[1].trim().replace(/\$(?:\{DIR\}|DIR|\{SCRIPT_DIR\}|SCRIPT_DIR)/g, dir);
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

export async function inspectAntigravityLauncher(binary: string, signal: AbortSignal): Promise<AntigravityLauncherBinding> {
  const launcherSha256 = await launcherDigest(binary, signal);
  const targetBinary = extractAntigravityLauncherTarget(binary);
  const targetSha256 = targetBinary ? await launcherDigest(targetBinary, signal) : undefined;
  return { binary, launcherSha256, targetBinary, targetSha256 };
}
