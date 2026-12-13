import { CoreError } from '@wombat/protocol';
import { t } from '@wombat/protocol/locale';
import metadata from '../package.json' with { type: 'json' };
import { configureLanguage } from './locale.js';
import { parseOptions } from './human-input.js';
import { writeHelp } from './help.js';

export async function runCli(args: string[]): Promise<number> {
  try {
    const argv = configureLanguage(args);
    if (argv[0]==='view'||argv[0]==='check') return await (await import('./workspace-cli.js')).workspaceCli(argv[0],argv.slice(1));
    if (argv[0] === 'system') return await (await import('./system-cli.js')).runSystemCli(argv.slice(1));
    if (argv[0]&&!argv[0].startsWith('-')) {
      const {isCommand,taskCli}=await import('./task-cli.js');
      if (isCommand(argv[0])) return await taskCli(argv[0],argv.slice(1));
    }
    const parsed = parseOptions(argv, [], ['--version']);
    if (parsed.positionals.length)
      throw new CoreError('INVALID_ARGUMENT', t('cli.invalidArgument', { value: parsed.positionals[0] }));
    if (parsed.flags.has('--version') && !parsed.help) {
      process.stdout.write((parsed.json
        ? JSON.stringify({ outputVersion: 5, name: 'Wombat', version: metadata.version })
        : 'Wombat ' + metadata.version) + '\n');
    } else writeHelp('root', argv);
    return 0;
  } catch (error) {
    const code = error instanceof CoreError ? error.code : 'INTERNAL_ERROR';
    const message = error instanceof Error ? error.message : String(error);
    if (args.includes('--json')) process.stdout.write(JSON.stringify({ outputVersion: 1, error: { code, message } }) + '\n');
    else process.stderr.write(message + '\n');
    return code === 'CANCELLED' ? 130 : 1;
  }
}
