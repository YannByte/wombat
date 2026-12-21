import type { CliHelp } from '@wombat/protocol';
import { t } from '@wombat/protocol/locale';

export function writeHelp(topic: 'root' | 'system', argv: readonly string[]): void {
  const command = topic === 'root' ? 'wombat' : 'wombat system';
  const doctor = 'wombat system doctor --json';
  const result: CliHelp = {
    outputVersion: 1,
    command,
    commands: topic === 'root' ? ['agents','models','task','case','compare','suite','lesson','report','diagnose','eval','improve','status','pause','cancel','stop','resume','view','apply','undo','change','explore','reflection','skill','system'] : ['review','doctor','update'],
    help: t(topic === 'root' ? 'cli.root.help' : 'cli.system.help'),
    examples: topic==='root'?[
      {task:t('cli.task.check'),command:'wombat diagnose'},
      {task:t('cli.task.eval'),command:'wombat eval "Monthly report"'},
      {task:t('cli.task.improve'),command:'wombat improve "Include refunds" --case CASE_ID'},
    ]:[{task:t('cli.system.doctor'),command:doctor}],
    next: topic==='root'?['wombat compare --help','wombat case list']:[doctor],
  };
  process.stdout.write((argv.includes('--json') ? JSON.stringify(result) : [result.help,...(topic==='root'?result.examples.map(example=>example.command):[])].join('\n')) + '\n');
}
