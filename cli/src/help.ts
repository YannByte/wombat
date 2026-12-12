import type { CliHelp } from '@wombat/protocol';
import { t } from '@wombat/protocol/locale';

export function writeHelp(topic: 'root' | 'system', argv: readonly string[]): void {
  const command = topic === 'root' ? 'wombat' : 'wombat system';
  const schema = 'wombat system api harness --json';
  const result: CliHelp = {
    outputVersion: 1,
    command,
    commands: topic === 'root' ? ['system','view','agent'] : ['api', 'call', 'doctor', 'update'],
    help: t(topic === 'root' ? 'cli.root.help' : 'cli.system.help'),
    examples: [{ task: t('cli.harness.schema'), command: schema }],
    next: [schema],
  };
  process.stdout.write((argv.includes('--json') ? JSON.stringify(result) : result.help) + '\n');
}
