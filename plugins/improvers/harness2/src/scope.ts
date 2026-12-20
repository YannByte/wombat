import {CoreError} from '@wombat/protocol/contracts';
import type {Improver} from '@wombat/improvement';

// A suggestion is a bounded choice among discovered assets. Free text
// cannot introduce a path or turn a read dependency into an edit.
export const selectFiles:NonNullable<Improver['selectFiles']>=({goal,entry,subjects,assets})=>{
  const selected=new Map<string,string>();
  const text=goal.toLowerCase();
  const categories=[
    ['skill',/\bskills?\b|技能/],['script',/\b(?:scripts?|helpers?)\b|脚本/],
    ['hook',/\bhooks?\b|钩子/],['subagent',/\bsub[ -]?agents?\b|子\s*agent/],
  ] as const;
  for (const file of assets) {
    const name=file.path.toLowerCase();
    const stem=name.split('/').at(-1)!.replace(/\.[^.]+$/,'');
    const label=file.components.includes('script')?stem:name.match(/(?:skills|sub_agents)\/([^/]+)\//)?.[1]??stem;
    if (subjects.includes(file.path)) selected.set(file.path,'finding');
    else if (text.includes(name) || label.length>=3 && !['agents','hooks','skill','agent'].includes(label) &&
        text.split(/[^a-z0-9_-]+/).includes(label)) selected.set(file.path,'goal');
  }
  for (const [kind,match] of categories) {
    if (!match.test(text)) continue;
    const candidates=assets.filter(a=>a.components.includes(kind));
    if (candidates.some(c=>selected.has(c.path))) continue;
    if (candidates.length!==1) throw new CoreError('INVALID_ARGUMENT','Specify the intended component paths.',
      {field:'paths',component:kind,alternatives:candidates.slice(0,8).map(c=>c.path)});
    selected.set(candidates[0].path,'component');
  }
  if (!selected.size && !assets.some(a=>a.path===entry) && !subjects.length && !/instructions?|指令|guardrails?|约束|记忆|memory|工具指导|agents\.md/i.test(goal))
    throw new CoreError('INVALID_ARGUMENT','Specify a file to create.',{field:'paths',component:'Harness',alternatives:[]});
  if (!selected.size || /instructions?|指令|工作流|workflow|guardrails?|约束|记忆|memory|工具指导/i.test(goal))
    selected.set(entry,'entry');
  return [...selected].map(([path,reason])=>({path,reason}));
};
