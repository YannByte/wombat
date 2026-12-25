import {extractYamlFrontmatter} from '@wombat/workspace';
import {CoreError} from '@wombat/runtime/contracts';
import {digest,object,type SessionComponent} from '@wombat/runtime';
import {parseJsonStrict} from '@wombat/agent-support';
import type {ComponentFile} from '@wombat/workspace';

const rolePath=/^sub_agents\/([a-z][a-z0-9-]{0,31})\/AGENT\.md$/;
const hookPath='.dsh/hooks.json';
const filled=(value:unknown):value is string=>typeof value==='string' && !!value.trim() && !value.includes('\0');
const only=(value:Record<string,unknown>,keys:string[])=>Object.keys(value).every(key=>keys.includes(key));

// These are Wombat declarations. No workspace module or Cordis patch is loaded.
function role(file:string,text:string) {
  const name=rolePath.exec(file)?.[1];
  const meta=extractYamlFrontmatter(text);
  if (!name || name==='lead' || !meta.present || !meta.valid || !filled(meta.data.description) ||
      !filled(meta.body) || !only(meta.data,['name','description']) ||
      (Object.hasOwn(meta.data,'name') && meta.data.name!==name)) return;
  return {name,description:meta.data.description,instructions:meta.body};
}

type Hook={matcher?:string;command:string;timeout:number};
function commands(text:string) {
  const parsed=parseJsonStrict(text);
  if (!parsed.ok || !object(parsed.value) || !only(parsed.value,['hooks'])) return;
  const hooks=parsed.value.hooks;
  if (!object(hooks) || !only(hooks,['PostToolUse']) || !Array.isArray(hooks.PostToolUse)) return;
  const result:Hook[]=[];
  for (const group of hooks.PostToolUse) {
    if (!object(group) || !only(group,['matcher','hooks']) || !Array.isArray(group.hooks) || !group.hooks.length) return;
    const matcher=group.matcher;
    if (matcher!==undefined && (!filled(matcher) || !/^(?:\*|[a-z][a-z0-9_-]{0,63})$/i.test(matcher))) return;
    for (const hook of group.hooks) {
      if (!object(hook) || !only(hook,['type','command','timeout','async']) || hook.type!=='command' ||
          !filled(hook.command) || Buffer.byteLength(hook.command)>32768 || result.length>=32 ||
          (hook.async!==undefined && hook.async!==false)) return;
      const timeout=hook.timeout===undefined?10:hook.timeout;
      if (typeof timeout!=='number' || !Number.isInteger(timeout) || timeout<1 || timeout>60) return;
      result.push({matcher:matcher?.toLowerCase(),command:hook.command,timeout});
    }
  }
  return result.length?result:undefined;
}

export function dshComponent(file:string):ComponentFile|undefined {
  const trial=process.platform==='darwin'?'session':'unsupported';
  if (file===hookPath) return {components:['hook'],trial,validate:text=>!!commands(text)};
  if (rolePath.test(file)) return {components:['subagent'],trial,validate:text=>!!role(file,text)};
}

export function compileComponents(files:readonly SessionComponent[]) {
  const roles=[];
  let hook;
  const seen=new Set<string>();
  for (const {path,text,sha256} of files) {
    if (seen.has(path) || digest(text)!==sha256) throw new CoreError('CHANGE_CONFLICT','DSH component drift or duplicate.');
    seen.add(path);
    const entry=rolePath.test(path)?role(path,text):undefined;
    const groups=path===hookPath?commands(text):undefined;
    if (entry) roles.push({path,sha256,...entry});
    else if (groups) hook={path,sha256,groups};
    else throw new CoreError('CAPABILITY_UNAVAILABLE','Unsupported DSH session component.');
  }
  return {roles,hook};
}
export type Components=ReturnType<typeof compileComponents>;
