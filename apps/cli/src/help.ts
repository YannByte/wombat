import type { CliHelp } from '@wombat/protocol';
import { t } from '@wombat/protocol/locale';

export function writeHelp(topic: 'root' | 'system', argv: readonly string[]): void {
  const command = topic === 'root' ? 'wombat' : 'wombat system';
  const schema = 'wombat system api harness --json';
  const result: CliHelp = {
    outputVersion: 1,
    command,
    commands: topic === 'root' ? ['agents','models','check','eval','improve','status','pause','cancel','stop','resume','view','apply','undo','system'] : ['api','call','approve','review','doctor','update'],
    help: t(topic === 'root' ? 'cli.root.help' : 'cli.system.help'),
    examples: topic==='root'?[
      {task:t('cli.task.check'),command:'wombat check'},
      {task:t('cli.task.eval'),command:'wombat eval "Monthly report"'},
      {task:t('cli.task.improve'),command:'wombat improve "Include refunds" --case CASE_ID'},
    ]:[{task:t('cli.harness.schema'),command:schema}],
    next: [schema],
  };
  process.stdout.write((argv.includes('--json') ? JSON.stringify(result) : [result.help,...(topic==='root'?result.examples.map(example=>example.command):[])].join('\n')) + '\n');
}
