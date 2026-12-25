import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, realpathSync, lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { CoreError } from '@wombat/runtime/contracts';

export async function launcherDigest(binary: string, signal: AbortSignal): Promise<string> {
  // The launcher may be a large native binary or a script selected by the caller.
  const stream = createReadStream(binary, { signal });
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > 512 * 1024 * 1024)
      throw new CoreError('RESOURCE_LIMIT', 'The agent executable exceeds its binding limit.');
    hash.update(chunk);
  }
  return hash.digest('hex');
}

export function resolveExecutable(selected: string, envPath = process.env.PATH ?? ''): string | undefined {
  const candidates = path.isAbsolute(selected)
    ? [selected]
    : envPath
        .split(path.delimiter)
        .filter(Boolean)
        .flatMap((directory) =>
          process.platform === 'win32' && !path.extname(selected)
            ? [path.resolve(directory, selected + '.exe'), path.resolve(directory, selected + '.cmd')]
            : [path.resolve(directory, selected)],
        );
  const found = candidates.find((file) => existsSync(file));
  return found ? realpathSync(found) : undefined;
}

// Login is a separate privilege from being a configurable executable.
export async function verifyNative(file: string, team: string, id: string, signal?: AbortSignal) {
  if (process.platform !== 'darwin' || !path.isAbsolute(file) || realpathSync(file) !== file)
    throw new CoreError('ISOLATION_UNCONFIRMED', 'Untrusted native login client.');
  try {
    await promisify(execFile)(
      '/usr/bin/codesign',
      [
        '--verify',
        '-R=anchor apple generic and certificate leaf[subject.OU] = "' +
          team +
          '" and identifier "' +
          id +
          '"',
        file,
      ],
      { signal, timeout: 12000, maxBuffer: 8192 },
    );
  } catch {
    throw new CoreError(
      signal?.aborted ? 'CANCELLED' : 'ISOLATION_UNCONFIRMED',
      'Native login client verification failed.',
    );
  }
}

// Read a small wrapper without invoking it. Only resolve literal absolute
// exec targets, known launcher directory placeholders or a host signature.
export function launcherTarget(
  binary: string,
  desktop?: (text: string, dir: string) => string | undefined,
): string | undefined {
  try {
    const stat = lstatSync(binary);
    if (!stat.isFile() || stat.size === 0 || stat.size > 64 * 1024) return undefined;
    const raw = readFileSync(binary);
    if (raw[0] !== 0x23 || raw[1] !== 0x21) return undefined;
    const text = raw.toString('utf8');
    const dir = path.dirname(binary);
    const special = desktop?.(text, dir);
    if (special) return realpathSync(special);
    const patterns = [
      /(?:^|\n)\s*exec\s+"([^"\n]+)"/,
      /(?:^|\n)\s*exec\s+'([^'\n]+)'/,
      /(?:^|\n)\s*exec\s+(\/[^\s"'`;|&]+)/,
    ];
    for (const pattern of patterns) {
      const match = pattern.exec(text);
      if (!match?.[1]) continue;
      const candidate = match[1].trim().replace(/\$(?:\{DIR\}|DIR|\{SCRIPT_DIR\}|SCRIPT_DIR)/g, () => dir);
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

export interface LauncherBinding {
  readonly binary: string;
  readonly launcherSha256: string;
  readonly targetBinary?: string;
  readonly targetSha256?: string;
}

export async function bindLauncher(
  binary: string,
  signal: AbortSignal,
  target: (file: string) => string | undefined,
): Promise<LauncherBinding> {
  const launcherSha256 = await launcherDigest(binary, signal);
  const targetBinary = target(binary);
  const targetSha256 = targetBinary ? await launcherDigest(targetBinary, signal) : undefined;
  return { binary, launcherSha256, targetBinary, targetSha256 };
}
