import {extractYamlFrontmatter} from '@wombat/workspace';
import {object,type ComponentFile} from '@wombat/workspace';
import {parseJsonStrict,parseTomlSafe} from '@wombat/agent-support';
import {CODEX_HOOK_EVENTS} from './static.js';

const filled=(value:unknown):value is string=>typeof value==='string' && !!value.trim() && !value.includes('\0');
const only=(value:Record<string,unknown>,keys:string[])=>Object.keys(value).every(key=>keys.includes(key));
type Group={matcher?:string;hooks:{type:'command';command:string;timeout:number}[]};
export function commandHooks(text:string) {
  const parsed=parseJsonStrict(text);
  if (!parsed.ok || !object(parsed.value) || !only(parsed.value,['hooks']) || !object(parsed.value.hooks)) return;
  const hooks:Record<string,Group[]>={};
  let count=0;
  for (const [event,groups] of Object.entries(parsed.value.hooks)) {
    if (!CODEX_HOOK_EVENTS.has(event) || !Array.isArray(groups) || !groups.length) return;
    hooks[event]=[];
    for (const group of groups) {
      if (!object(group) || !only(group,['matcher','hooks']) ||
          (group.matcher!==undefined && typeof group.matcher!=='string') ||
          !Array.isArray(group.hooks) || !group.hooks.length) return;
      const commands:Group['hooks']=[];
      for (const row of group.hooks) {
        if (!object(row) || !only(row,['type','command','timeout','async']) ||
            row.type!=='command' || row.async!==undefined && row.async!==false ||
            !filled(row.command) || Buffer.byteLength(row.command)>32768 || ++count>32) return;
        const timeout=row.timeout??10;
        if (typeof timeout!=='number' || !Number.isSafeInteger(timeout) || timeout<1 || timeout>60) return;
        commands.push({type:'command',command:row.command,timeout});
      }
      hooks[event].push({matcher:group.matcher,hooks:commands});
    }
  }
  if (count) return hooks;
}

export function agentRole(file:string,text:string) {
  const native=/^\.codex\/agents\/([\w-]+)\.toml$/.exec(file);
  const name=native?.[1]??/^sub_agents\/([\w-]+)\/AGENT\.md$/.exec(file)?.[1];
  if (!name || ['default','worker','explorer','max_depth','max_threads'].includes(name)) return;
  if (native) {
    const parsed=parseTomlSafe(text);
    if (!parsed.ok || !object(parsed.value) || !only(parsed.value,['name','description','developer_instructions'])) return;
    const {description,developer_instructions}=parsed.value;
    if (parsed.value.name===name && filled(description) && filled(developer_instructions))
      return {name,description,instructions:developer_instructions};
  } else {
    const meta=extractYamlFrontmatter(text);
    if (meta.present && meta.valid && filled(meta.data.description) && filled(meta.body) &&
        (!Object.hasOwn(meta.data,'name') || meta.data.name===name))
      return {name,description:meta.data.description,instructions:meta.body};
  }
}

export function codexComponent(name:string):ComponentFile|undefined {
  if (name==='.codex/hooks.json') return {components:['hook'],trial:process.platform==='darwin'?'session':'unsupported',
    validate:text=>!!commandHooks(text)};
  if (/^(?:\.codex\/agents\/[\w-]+\.toml|sub_agents\/[\w-]+\/AGENT\.md)$/.test(name))
    return {components:['subagent'],trial:'session',validate:text=>!!agentRole(name,text)};
}
