import { createHash } from 'node:crypto';
import { createReadStream, existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { CoreError } from '@wombat/protocol/shared';

export async function launcherDigest(binary: string, signal: AbortSignal): Promise<string> {
  // The launcher may be a large native binary or a script selected by the caller.
  const stream = createReadStream(binary, { signal });
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > 512 * 1024 * 1024) throw new CoreError('RESOURCE_LIMIT', 'The agent executable exceeds its binding limit.');
    hash.update(chunk);
  }
  return hash.digest('hex');
}

export function resolveExecutable(selected: string, envPath = process.env.PATH ?? ''): string | undefined {
  const candidates = path.isAbsolute(selected)
    ? [selected]
    : envPath.split(path.delimiter).filter(Boolean).flatMap(directory =>
        process.platform === 'win32' && !path.extname(selected)
          ? [path.resolve(directory, selected + '.exe'), path.resolve(directory, selected + '.cmd')]
          : [path.resolve(directory, selected)],
      );
  const found = candidates.find(file => existsSync(file));
  return found ? realpathSync(found) : undefined;
}
