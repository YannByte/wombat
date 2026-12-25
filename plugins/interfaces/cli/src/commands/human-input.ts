import { parseArgs, type ParseArgsConfig } from 'node:util';
import { terminal } from '../session.js';
import { CoreError } from '@wombat/runtime/contracts';
import { t } from '../copy/index.js';

export function invalidInput(value: string): never {
  throw new CoreError('INVALID_ARGUMENT', t('cli.invalidArgument', { value }));
}
export function parseOptions(
  argv: readonly string[],
  valued: readonly string[],
  booleans: readonly string[] = [],
  repeated: readonly string[] = [],
) {
  const values = new Map<string, string[]>(),
    flags = new Set<string>(),
    positionals: string[] = [];
  const options: NonNullable<ParseArgsConfig['options']> = { help: { type: 'boolean', short: 'h' } };
  for (const key of ['--json', '--no-input', ...booleans]) options[key.slice(2)] = { type: 'boolean' };
  for (const key of valued) options[key.slice(2)] = { type: 'string', multiple: repeated.includes(key) };
  let parsed;
  try {
    parsed = parseArgs({ args: [...argv], options, tokens: true, allowPositionals: true });
  } catch (error) {
    const name = error instanceof Error && error.message.match(/'(-[^']+)'/)?.[1];
    return invalidInput(name || 'options');
  }
  for (const token of parsed.tokens) {
    if (token.kind === 'positional') {
      if (token.value === '-' && !argv.slice(0, token.index).includes('--')) invalidInput('-');
      positionals.push(token.value);
    } else if (token.kind === 'option') {
      const key = '--' + token.name;
      if (token.value === undefined) {
        if (flags.has(key)) invalidInput(key);
        flags.add(key);
      } else {
        if (!token.value || token.value.includes('\0') || (values.has(key) && !repeated.includes(key)))
          invalidInput(key);
        values.set(key, [...(values.get(key) ?? []), token.value]);
      }
    }
  }
  return {
    values,
    flags,
    positionals,
    get: (key: string) => values.get(key)?.[0],
    all: (key: string) => values.get(key) ?? [],
    help: flags.has('--help'),
    json: flags.has('--json'),
  };
}
export function integer(value: string, key: string, min: 0 | 1 = 1, fail = invalidInput) {
  const number = Number(value);
  return (min === 0 ? /^\d+$/ : /^[1-9]\d*$/).test(value) && Number.isSafeInteger(number)
    ? number
    : fail(key);
}
export async function withCancellation<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  return run(terminal().signal);
}

export function isRepetitionCount(value:number):value is 1|3|5 {
  return value===1||value===3||value===5;
}
