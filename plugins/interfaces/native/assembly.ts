export const guides={
  diagnose:['diagnosis','diagnose-agent-behavior','Project overview, recent priorities, repeated mistakes, post-adoption review, 看看项目、最近最值得优化什么、反复漏测、采用后复查'],
  improve:['improvement','improve-agent-workflow','Improve an Agent workflow or instructions, 改进工作流'],
  compare:['evaluation','compare-instruction-versions','Compare instruction revisions and verify behavior, 对照验证'],
  skill:['evaluation','debug-skill-triggers','Investigate Skill activation, Skill 误触发'],
  lesson:['workspace','save-agent-lesson','Retain a reusable practice or lesson, 沉淀经验'],
} as const;
// Owners provide the method and evidence requirements. Only this frontend chooses paths.
const contributions={
  diagnose:[],
  improve:['improvers/harness2','improvers/rules'],
  compare:['evaluators/standard','scorers/standard'],
  skill:['agents/codex'],
  lesson:['improvement']
} as const;
export type Topic=keyof typeof guides;
export const topics=Object.keys(guides) as Topic[];
export const nameFor=(topic:Topic,multi:boolean)=>multi?guides[topic][1]:'wombat';

export function assembleSkills(host:string,multi:boolean,read:(file:string)=>string,put:(file:string,value:string)=>void){
  const template=read('plugins/interfaces/native/skill/SKILL.md');
  const routes=topics.map(t=>'- '+guides[t][2]+' → [guide](references/'+t+'.md)').join('\n');
  for(const name of new Set(topics.map(t=>nameFor(t,multi)))){
    const dir='skills/'+name;
    const description=multi?guides[topics.find(t=>guides[t][1]===name)!][2]:
      'Use Wombat for '+topics.map(t=>guides[t][2]).join(', ');
    put(dir+'/SKILL.md',template.replace('{{name}}',name).replace('{{description}}',description)
      .replace('{{routes}}',routes).replace('{{host}}',host));
    // Keep the same guides available when the user switches goals mid-conversation.
    for(const t of topics){
      const sections=[guides[t][0],...contributions[t]].map(owner=>read('plugins/'+owner+'/native/'+t+'.md'));
      if(sections.some(s=>!s.trim()))throw Error('Missing guidance for '+t);
      put(dir+'/references/'+t+'.md',sections.join('\n\n'));
    }
  }
}
