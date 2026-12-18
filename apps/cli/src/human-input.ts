import {CoreError} from '@wombat/protocol';
import {t} from '@wombat/protocol/locale';

export function invalidInput(value: string): never {
  throw new CoreError('INVALID_ARGUMENT', t('cli.invalidArgument', {value}));
}
export function parseOptions(argv: readonly string[], valued: readonly string[], booleans: readonly string[] = [], repeated: readonly string[] = []) {
  const values = new Map<string, string[]>(), flags = new Set<string>(), positionals: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if(arg==='--'){positionals.push(...argv.slice(i+1));break;}
    if (!arg.startsWith('-')) {positionals.push(arg); continue;}
    const [name, inline] = arg.split(/=(.*)/s);
    if (['--help', '-h', '--json', '--no-input', ...booleans].includes(name)) {
      if (inline !== undefined || flags.has(name)) invalidInput(name);
      flags.add(name); continue;
    }
    if (!valued.includes(name) || values.has(name) && !repeated.includes(name)) invalidInput(name);
    const value = inline ?? argv[++i];
    if (!value || inline===undefined && value.startsWith('--') || value.includes('\0')) invalidInput(name);
    values.set(name, [...values.get(name) ?? [], value]);
  }
  return {values, flags, positionals, get: (key: string) => values.get(key)?.[0], all: (key: string) => values.get(key) ?? [], help: flags.has('--help') || flags.has('-h'), json: flags.has('--json')};
}
export async function withCancellation<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController(), stop = () => controller.abort();
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
  try {return await run(controller.signal);}
  finally {process.off('SIGINT', stop); process.off('SIGTERM', stop);}
}
