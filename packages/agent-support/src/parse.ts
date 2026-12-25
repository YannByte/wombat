import { load, JSON_SCHEMA, Type } from 'js-yaml';
import { parse as parseToml } from 'smol-toml';
import { object } from '@wombat/runtime/utilities';

export function utf8ByteLength(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

export type JsonParseResult =
  | { ok: true; value: unknown }
  | { ok: false; reason: 'invalid' | 'duplicate_keys' };

export function parseJsonStrict(text: string): JsonParseResult {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  try {
    load(text, { schema: JSON_SCHEMA });
  } catch {
    return { ok: false, reason: 'duplicate_keys' };
  }
  return { ok: true, value };
}

export type TomlParseResult =
  | { ok: true; value: unknown }
  | { ok: false };

export function parseTomlSafe(text: string): TomlParseResult {
  try {
    return { ok: true, value: parseToml(text) };
  } catch {
    return { ok: false };
  }
}

export type YamlParseResult =
  | { ok: true; value: unknown; hasDynamicTag: boolean }
  | { ok: false };

export function parseYamlSafe(text: string, options?: { allowJsTag?: boolean }): YamlParseResult {
  let hasDynamicTag = false;
  const schema = options?.allowJsTag
    ? JSON_SCHEMA.extend([new Type('tag:yaml.org,2002:js', {
        kind: 'scalar',
        construct: (raw: string) => { hasDynamicTag = true; return raw; },
      })])
    : JSON_SCHEMA;
  try {
    return { ok: true, value: load(text, { schema }), hasDynamicTag };
  } catch {
    return { ok: false };
  }
}
