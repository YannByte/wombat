import { CoreError } from '@wombat/protocol/shared';
import { createHash } from 'node:crypto';
import path from 'node:path';

export const digest = (content: string | Uint8Array) => createHash('sha256').update(content).digest('hex');

export function within(parent: string, child: string): boolean {
  const inside = path.relative(parent, child);
  return !path.isAbsolute(inside) && inside !== '..' && !inside.startsWith('..' + path.sep);
}

export function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

export const storageError = () => new CoreError('INVALID_RECORD', 'Unsupported or damaged workspace record.');

export function workspaceSlug(name: string) {
  return name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,48).replace(/^-|-$/g,'') || 'workspace';
}

export const scopedId=/^[a-f0-9]{12}_[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
