import {CoreError} from '@wombat/runtime/contracts';
import {t} from '../copy/index.js';
import {terminal} from '../session.js';

import {writeHelp} from './help.js';

export function parseUpdateArgs(argv: string[]): {
  version: string;
  check: boolean;
  json: boolean;
  help: boolean;
} {
  let version = 'latest',
    check = false,
    json = false,
    help = false;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--check') {
      if (check) throw new CoreError('INVALID_ARGUMENT', t('cli.update.repeated', { value: arg }));
      check = true;
    } else if (arg === '--json') {
      if (json) throw new CoreError('INVALID_ARGUMENT', t('cli.update.repeated', { value: arg }));
      json = true;
    } else if (arg === '--help' || arg === '-h') help = true;
    else if (arg === '--version' || arg.startsWith('--version=')) {
      if (version !== 'latest')
        throw new CoreError('INVALID_ARGUMENT', t('cli.update.repeated', { value: '--version' }));
      version = arg === '--version' ? argv[++index] : arg.slice('--version='.length);
      if (
        !version ||
        version.startsWith('-') ||
        !/^v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version)
      )
        throw new CoreError('INVALID_ARGUMENT', t('cli.update.invalidVersion'));
    } else throw new CoreError('INVALID_ARGUMENT', t('cli.update.invalidArgument', { value: arg }));
  }
  return { version, check, json, help };
}


export async function runUpdateCli(argv: string[]): Promise<number> {
  const invocation = parseUpdateArgs(argv);
  if(invocation.help){writeHelp('system',argv);return 0;}
  const result=await terminal().operations.maintenance({
    action:invocation.check?'check':'update', version:invocation.version,
  },terminal().signal);
  if(result.action!=='update')throw new CoreError('PROTOCOL_ERROR','update');
  if(result.cleanupPending&&!invocation.json)terminal().stderr.write(t('cli.update.cleanup')+'\n');
  if (invocation.json) terminal().stdout.write(JSON.stringify(result) + '\n');
  else if (result.updated)
    terminal().stdout.write(
      t('cli.update.updated', {
        from: result.currentVersion,
        to: result.availableVersion,
      }) + '\n',
    );
  else if (!result.updateAvailable)
    terminal().stdout.write(t('cli.update.current', { version: result.currentVersion }) + '\n');
  else
    terminal().stdout.write(
      t('cli.update.available', {
        current: result.currentVersion,
        available: result.availableVersion,
      }) + '\n',
    );
  return 0;
}
