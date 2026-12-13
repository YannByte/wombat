import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { CoreError } from '@wombat/protocol/shared';

export async function launcherDigest(binary: string, signal: AbortSignal) {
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
