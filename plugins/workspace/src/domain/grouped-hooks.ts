import path from 'node:path';
import { nativeFact, object, type Files, type Scope, type NativeFact } from './workspace-inventory.js';
import type { AgentConfiguration, Hook } from '../ports/agent.js';

type Policy = {
  names: readonly string[];
  fields: Readonly<Record<string, 'string' | 'number' | 'boolean' | 'array' | 'object'>>;
  events: ReadonlySet<string>;
  parse(name: string, text: string): { ok: true; value: unknown } | { ok: false; reason?: string };
  validField?(name: string, value: unknown): boolean;
  note?(name: string, count: number): string;
  target(command: string, scope: Scope, event: string): Hook['target'];
  otherHook(item: Record<string, unknown>): boolean;
  foreignVariable?(command: string): Hook['foreignProjectVariable'];
};

export function groupedHookConfiguration(files: Files, scope: Scope, policy: Policy) {
  const facts: NativeFact[] = [];
  const records: AgentConfiguration[] = [];
  const hooks: Hook[] = [];

  for (const name of policy.names) {
    const file = files.file(path.join(scope.project, name));
    if (file.state === 'missing') continue;
    const parsed = file.text === undefined ? undefined : policy.parse(name, file.text);
    const value = parsed?.ok ? parsed.value : undefined;
    const duplicateHandlingUnconfirmed = parsed && !parsed.ok && parsed.reason === 'duplicate_keys';
    if (!object(value) || duplicateHandlingUnconfirmed) {
      const status = file.state === 'present' && !duplicateHandlingUnconfirmed ? 'invalid' : 'unknown';
      facts.push(
        nativeFact(
          file,
          status,
          status === 'invalid'
            ? 'Agent configuration has invalid syntax.'
            : duplicateHandlingUnconfirmed
              ? 'The agent interpretation of repeated JSON keys is unconfirmed.'
              : 'Agent configuration could not be observed.',
        ),
      );
      continue;
    }

    const invalid = Object.entries(policy.fields).find(([key, type]) => {
      if (!Object.hasOwn(value, key)) return false;
      const part = value[key];
      return type === 'object'
        ? !object(part)
        : type === 'array'
          ? !Array.isArray(part) || part.some((item) => typeof item !== 'string')
          : typeof part !== type || policy.validField?.(key, part) === false;
    })?.[0];

    records.push({ value, source: file, ...(invalid ? { invalid } : {}) });
    const note = policy.note?.(name, records.length) ?? '';
    const unsupported = Object.keys(value).some(
      (key) => !Object.hasOwn(policy.fields, key) && key !== '$schema',
    );
    facts.push(
      nativeFact(
        file,
        invalid ? 'invalid' : unsupported ? 'unknown' : 'present',
        invalid
          ? `Configuration field "${invalid}" has the wrong type.`
          : unsupported
            ? 'Recognized fields are valid. Extension fields are unconfirmed.' + note
            : 'Recognized configuration fields are valid.' + note,
      ),
    );

    if (invalid === 'hooks' || !object(value.hooks)) continue;
    let offset = 0;
    for (const [event, groups] of Object.entries(value.hooks)) {
      const target = (command: string) => policy.target(command, scope, event);
      if (!Array.isArray(groups)) {
        hooks.push({
          source: file,
          name: event,
          offset,
          target: target(''),
          valid: false,
          supported: policy.events.has(event),
        });
        continue;
      }
      for (const [g, group] of groups.slice(0, 32).entries()) {
        if (
          !object(group) ||
          (group.matcher !== undefined && typeof group.matcher !== 'string') ||
          !Array.isArray(group.hooks)
        ) {
          hooks.push({
            source: file,
            name: `${event}/${g + 1}`,
            offset,
            target: target(''),
            valid: false,
            supported: policy.events.has(event),
          });
          continue;
        }
        for (const [i, row] of group.hooks.slice(0, 32).entries()) {
          const command =
            object(row) && row.type === 'command' && typeof row.command === 'string'
              ? row.command
              : undefined;
          if (command && file.text) {
            const quoted = file.text.indexOf(JSON.stringify(command), offset);
            offset = Math.max(offset, quoted >= 0 ? quoted + 1 : file.text.indexOf(command, offset));
          }
          const valid =
            object(row) &&
            (row.type === 'command'
              ? Boolean(command?.trim())
              : ['prompt', 'agent'].includes(String(row.type))
                ? typeof row.prompt === 'string'
                : policy.otherHook(row));
          hooks.push({
            source: file,
            name: `${event}/${g + 1}/${i + 1}`,
            offset,
            command,
            foreignProjectVariable: command ? policy.foreignVariable?.(command) : undefined,
            target: target(command ?? ''),
            valid,
            supported: policy.events.has(event),
          });
          if (command) offset += command.length;
        }
      }
    }
  }
  return { records, facts, hooks };
}
