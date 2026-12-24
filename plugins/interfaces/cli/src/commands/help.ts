import {terminal} from '../session.js';
import type { CliHelp } from '../contracts.js';
import { t } from '../copy/index.js';

export function systemHelp(){
  return [t('cli.system.help'),t('cli.system.review'),
    'wombat system review EVALUATION_ID [--run ID] [--side baseline|candidate] [--assessment ID]',
    t('cli.system.doctor'),
    'wombat system doctor [--json]',
    t('cli.system.update'),
    'wombat system update [--check] [--version VERSION]'].join('\n');
}

export function writeHelp(topic: 'root' | 'system', argv: readonly string[]): void {
  const command = topic === 'root' ? 'wombat' : 'wombat system';
  const doctor = 'wombat system doctor --json';
  const result: CliHelp = {
    outputVersion: 1,
    command,
    commands: topic === 'root' ? ['agents','models','task','case','compare','trial','suite','lesson','report','diagnose','eval','improve','status','pause','cancel','stop','resume','view','apply','undo','change','explore','reflection','skill','system'] : ['review','doctor','update'],
    help: topic==='root'?t('cli.root.help')+'\n'+t('cli.verify.help'):systemHelp(),
    examples: topic==='root'?[
      {task:t('cli.task.check'),command:'wombat diagnose'},
      {task:t('cli.task.eval'),command:'wombat eval "Monthly report" --agent codex --model MODEL'},
      {task:t('cli.task.improve'),command:'wombat improve "Include refunds" --agent codex'},
    ]:[{task:t('cli.system.doctor'),command:doctor}],
    next: topic==='root'?['wombat compare --help','wombat case list']:[doctor],
  };
  terminal().stdout.write((argv.includes('--json') ? JSON.stringify(result) : result.help) + '\n');
}

/** Wrap usage notation only. Runnable commands, paths and evidence stay intact. */
export function usageLines(usage:string){
  const width=Math.min(88,Math.max(40,terminal().stdout.columns||80));
  return usage.split('\n').map(line=>{
    const rows:string[]=[];
    let current='';
    for(const token of line.match(/\[(?:[^\[\]]|\[[^\]]*\])*\]|\S+/g)??[]){
      if(current&&current.length+1+token.length>width){
        rows.push(current);
        current='    '+token;
      }else current+=(current?' ':'')+token;
    }
    return [...rows,current].join('\n');
  }).join('\n');
}

export function moreCommands(names:string[]){
  if(!names.length)return '';
  return usageLines(t('cli.moreCommands',{commands:names.map(name=>name.split(' ').at(-1)).join(' · ')}));
}
