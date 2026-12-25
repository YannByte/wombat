import { load, JSON_SCHEMA } from 'js-yaml';
import { object } from '@wombat/runtime';

export type FrontmatterResult =
  | { present: false; body: string }
  | { present: true; valid: false; body: string }
  | { present: true; valid: true; data: Record<string, unknown>; body: string };

export function extractYamlFrontmatter(text: string): FrontmatterResult {
  const normalized = text.startsWith('\uFEFF') ? text.slice(1) : text;
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(normalized);
  if (!match) {
    if (normalized.startsWith('---')) return { present: true, valid: false, body: '' };
    return { present: false, body: normalized };
  }
  const body = normalized.slice(match[0].length);
  try {
    const data: unknown = load(match[1], { schema: JSON_SCHEMA });
    if (object(data)) return { present: true, valid: true, data, body };
  } catch {
    /* Preserve the body for the host's invalid-manifest diagnostic. */
  }
  return { present: true, valid: false, body };
}
