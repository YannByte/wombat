import {parseOptions,invalidInput} from './human-input.js';
import {updateVersionValid} from '@wombat/maintenance/version';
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
  const {get,flags,positionals,json,help}=parseOptions(argv,['--version'],['--check']);
  if(positionals.length||flags.has('--no-input'))invalidInput(positionals[0]??'--no-input');
  const version=get('--version');
  if(version!==undefined&&!updateVersionValid(version))
    throw new CoreError('INVALID_ARGUMENT',t('cli.update.invalidVersion'));
  return {version:version??'latest',check:flags.has('--check'),json,help};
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
