import path from 'node:path';
import {appendFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {digest,object,type SessionComponent,type SessionEnvironment,type SessionTurn} from '@wombat/runtime';
import {CoreError} from '@wombat/runtime/contracts';
import {agentRole,commandHooks} from './components.js';
import type {connectCodex} from './rpc.js';

type Ref=Pick<SessionComponent,'path'|'sha256'>;
type Rpc=Awaited<ReturnType<typeof connectCodex>>;
const unsafe=()=>new CoreError('ISOLATION_UNCONFIRMED','Cannot confirm isolated Agent components.');
export type Installation={
  roles:Map<string,Ref>;
  hook?:Ref & {source:string;commands:string[]};
  config:string[];
};

export function installComponents(environment:SessionEnvironment,files:readonly SessionComponent[]):Installation {
  const {home,isolateCommand}=environment;
  const installation:Installation={roles:new Map(),config:[]};
  for (const {path:file,text,sha256} of files) {
    if (digest(text)!==sha256) throw unsafe();
    if (file==='.codex/hooks.json') {
      const hooks=commandHooks(text);
      if (!hooks || installation.hook || !isolateCommand) throw unsafe();
      const commands=[];
      for (const groups of Object.values(hooks)) for (const group of groups) for (const row of group.hooks) {
        row.command=isolateCommand(row.command);
        commands.push(row.command);
      }
      const source=path.join(home,'hooks.json');
      writeFileSync(source,JSON.stringify({hooks}),{flag:'wx',mode:0o400});
      installation.hook={path:file,sha256,source,commands};
    } else {
      const role=agentRole(file,text);
      if (!role || installation.roles.has(role.name)) throw unsafe();
      if (!installation.roles.size) {
        mkdirSync(path.join(home,'roles'),{mode:0o700});
        installation.config.push('[agents]','max_depth = 1','max_threads = 2');
      }
      installation.roles.set(role.name,{path:file,sha256});
      const target='roles/'+role.name+'.toml';
      writeFileSync(path.join(home,target),'developer_instructions = '+JSON.stringify(role.instructions)+'\n',{flag:'wx',mode:0o400});
      installation.config.push('[agents.'+JSON.stringify(role.name)+']',
        'description = '+JSON.stringify(role.description),'config_file = '+JSON.stringify(target));
    }
  }
  return installation;
}

// Trust only the exact, sandboxed commands generated in the private home. Check the
// running thread again before sending any task, including on versions that cache config.
export async function verifyHooks(rpc:Rpc,hook:NonNullable<Installation['hook']>,cwd:string,threadId?:string) {
  const result=await rpc.request('hooks/list',threadId?{threadId}:{cwds:[cwd]});
  if (!object(result) || !Array.isArray(result.data) || result.data.length!==1) throw unsafe();
  const entry=result.data[0];
  if (!object(entry) || !Array.isArray(entry.errors) || entry.errors.length ||
      !Array.isArray(entry.hooks) || entry.hooks.length!==hook.commands.length) throw unsafe();
  const commands=[...hook.commands];
  const config=[];
  for (const row of entry.hooks) {
    if (!object(row) || row.sourcePath!==hook.source || row.source!=='user' || row.handlerType!=='command' ||
        row.async!==false || row.enabled!==true || typeof row.command!=='string' || !commands.includes(row.command) ||
        typeof row.key!=='string' || !row.key.startsWith(hook.source+':') || typeof row.currentHash!=='string' ||
        !/^sha256:[0-9a-f]{64}$/.test(row.currentHash) || threadId && row.trustStatus!=='trusted') throw unsafe();
    commands.splice(commands.indexOf(row.command),1);
    config.push('[hooks.state.'+JSON.stringify(row.key)+']','trusted_hash = '+JSON.stringify(row.currentHash));
  }
  if (!threadId) appendFileSync(path.join(path.dirname(hook.source),'config.toml'),'\n'+config.join('\n')+'\n');
}

type Notification={method:string;params:unknown};
export function nativeActivity(events:Notification[],thread:string,turn:string) {
  const spawned=new Set<string>(),completed=new Set<string>(),failed=new Set<string>(),roles=new Map<string,string>();
  for (const {method,params:p} of events) {
    if (!object(p)) continue;
    if (method==='thread/started' && object(p.thread) && p.thread.parentThreadId===thread &&
        typeof p.thread.id==='string' && typeof p.thread.agentRole==='string') roles.set(p.thread.id,p.thread.agentRole);
    if (method==='turn/completed' && typeof p.threadId==='string' && object(p.turn))
      (p.turn.status==='completed'?completed:failed).add(p.threadId);
    if (method!=='item/completed' || p.threadId!==thread || !object(p.item)) continue;
    const item=p.item;
    if (item.type==='subAgentActivity' && typeof item.agentThreadId==='string' && item.agentThreadId!==thread) {
      if (item.kind==='started' && p.turnId===turn) spawned.add(item.agentThreadId);
      if (item.kind==='completed') completed.add(item.agentThreadId);
      if (item.kind==='interrupted') failed.add(item.agentThreadId);
    }
    if (p.turnId!==turn || item.type!=='collabAgentToolCall' || item.status!=='completed' || item.senderThreadId!==thread) continue;
    if (item.tool==='spawnAgent' && Array.isArray(item.receiverThreadIds))
      for (const id of item.receiverThreadIds) if (typeof id==='string' && id!==thread) spawned.add(id);
    if (object(item.agentsStates)) for (const [id,state] of Object.entries(item.agentsStates)) {
      if (!object(state)) continue;
      if (state.status==='completed') completed.add(id);
      if (state.status==='interrupted' || state.status==='errored') failed.add(id);
    }
  }
  const pending=[...spawned].some(id=>!completed.has(id) && !failed.has(id));
  return {spawned,completed,failed,roles,pending};
}

export async function componentRuns(rpc:Rpc,installed:Installation,events:Notification[],thread:string,turn:string) {
  const runs:NonNullable<SessionTurn['componentRuns']>=[];
  const {hook}=installed;
  if (hook) for (const {method,params:p} of events) {
    if (method!=='hook/completed' || !object(p) || p.threadId!==thread || p.turnId!==turn && p.turnId!==null) continue;
    if (object(p.run) && p.run.sourcePath===hook.source && p.run.source==='user' &&
        p.run.status==='completed' && typeof p.run.eventName==='string' && typeof p.run.id==='string')
      runs.push({path:hook.path,sha256:hook.sha256,event:p.run.eventName,id:p.run.id});
  }
  const {spawned,completed,failed,roles}=nativeActivity(events,thread,turn);
  for (const id of spawned) {
    if (!completed.has(id) || failed.has(id)) continue;
    if (!roles.has(id)) {
      const data=await rpc.request('thread/read',{threadId:id,includeTurns:false}).catch(()=>undefined);
      if (object(data) && object(data.thread) && data.thread.id===id && data.thread.parentThreadId===thread &&
          typeof data.thread.agentRole==='string') roles.set(id,data.thread.agentRole);
    }
    const role=roles.get(id);
    const ref=role && installed.roles.get(role);
    if (ref) runs.push({...ref,event:role,id});
  }
  return runs;
}
