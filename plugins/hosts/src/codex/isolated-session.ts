import {nativeUsage} from './usage.js';
import type {SessionUsage as Usage} from '@wombat/runtime';
import type { ModelSettings } from '@wombat/runtime';
import { CoreError } from '@wombat/protocol/shared';
import { object } from '@wombat/workspace';
import { within } from '@wombat/runtime';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { connectCodex } from './rpc.js';
import { nativeVersion, type CodexOptions } from './process.js';

export const skillProbeProfile = 'wombat_skill_read';
export const adviceProfile = 'wombat_advice_read';
export const trialProfile = 'wombat_trial_write';
const windowsRoot = process.env.SystemRoot ?? 'C:\\Windows';
const shellPath = process.platform === 'win32' ? path.join(windowsRoot, 'System32') + path.delimiter + windowsRoot :
  '/usr/bin:/bin:/usr/sbin:/sbin';

export function isolationConfig(profile: string, access: 'read' | 'write'): string {
  return [
    'default_permissions = "' + profile + '"',
    'approval_policy = "never"',
    'web_search = "disabled"',
    'allow_login_shell = false',
    'shell_environment_policy.inherit = "none"',
    'shell_environment_policy.set = { PATH = ' + JSON.stringify(shellPath) + ' }',
    '[features]',
    'hooks = false',
    'multi_agent = false',
    'apps = false',
    'plugins = false',
    'shell_snapshot = false',
    '[permissions.' + profile + '.filesystem]',
    '":minimal" = "read"',
    '":workspace_roots" = { "." = "' + access + '" }',
    '[permissions.' + profile + '.network]',
    'enabled = false',
    '',
  ].join('\n');
}

export function prepareIsolation(home: string, config: string): void {
  writeFileSync(path.join(home, 'config.toml'), config, { mode: 0o600, flag: 'wx' });
}

export function isolationOptions(home: string, cwd: string, expectedBinary?: string): CodexOptions {
  const env: NodeJS.ProcessEnv = { HOME: home, USERPROFILE: home, TMPDIR: home, TEMP: home, TMP: home };
  for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'LANG', 'LC_ALL', 'OPENAI_API_KEY', 'CODEX_API_KEY',
    'HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY', 'NO_PROXY', 'NODE_USE_ENV_PROXY'] as const) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  return { codexHome: home, cwd, env, codexTimeoutMs: 15000, codexBinaryPath: expectedBinary };
}

export function isolatedVersion(home: string, cwd: string, signal: AbortSignal): Promise<string> {
  return nativeVersion({ signal }, isolationOptions(home, cwd));
}

type NativeNotification = { method: string; params: unknown };
export type NativeTurn = {
  status: 'completed' | 'failed' | 'interrupted' | 'aborted';
  events: NativeNotification[];
  usage: Usage;
  threadId?: string;
  turnId?: string;
  reason?: string;
};

type IsolatedProfile = typeof skillProbeProfile | typeof trialProfile | typeof adviceProfile;
type CodexRpc = Awaited<ReturnType<typeof connectCodex>>;

// Check only explicitly requested profiles. A missing entry or incomplete
// catalogue cannot authorize a fallback to a different effort.
async function confirmEfforts(rpc:CodexRpc,model:string,settings:ModelSettings) {
  let pending=[{model,effort:settings.effort}].filter(p=>p.effort);
  let cursor:string|null=null;
  const seen=new Set<string>();
  while (pending.length && seen.size<32) {
    const page:unknown=await rpc.request('model/list',{cursor,limit:100});
    if (!object(page)||!Array.isArray(page.data)) break;
    const models=page.data;
    pending=pending.filter(p=>!models.some(m=>object(m)&&m.model===p.model &&
      Array.isArray(m.supportedReasoningEfforts)&&m.supportedReasoningEfforts.some(o=>object(o)&&o.reasoningEffort===p.effort)));
    if (typeof page.nextCursor!=='string'||!page.nextCursor||seen.has(page.nextCursor)) break;
    cursor=page.nextCursor;
    seen.add(cursor);
  }
  if (pending.length) throw new CoreError('MODEL_PROFILE_UNSUPPORTED','The host does not advertise the requested model and effort.');
}

async function startIsolatedThread(rpc: CodexRpc, cwd: string, model: string, profile: IsolatedProfile, approved:string[] = [],
  settings:ModelSettings={}): Promise<string> {
  await confirmEfforts(rpc,model,settings);
  const {effort,speed}=settings;
  const serviceTier=speed==='fast'?'priority':undefined;
  const start = await rpc.request('thread/start', { cwd, model, ephemeral: true,serviceTier,
    config:effort?{model_reasoning_effort:effort}:undefined });
  if (!object(start) || !object(start.thread) || typeof start.thread.id !== 'string' ||
      !start.thread.id || start.thread.id.length > 128 || start.thread.ephemeral !== true) {
    throw new CoreError('ISOLATION_UNCONFIRMED', 'The host could not attest to an isolated workspace session.');
  }
  if (start.model !== model || effort && start.reasoningEffort!==effort || serviceTier && start.serviceTier!==serviceTier)
    throw new CoreError('MODEL_PROFILE_UNCONFIRMED','The host did not confirm the requested model settings.');
  const writable = profile === trialProfile;
  if (!object(start.activePermissionProfile) || start.activePermissionProfile.id !== profile ||
      !object(start.sandbox) || start.sandbox.type !== (writable ? 'workspaceWrite' : 'readOnly') ||
      start.sandbox.networkAccess !== false ||
      (writable && (start.sandbox.excludeTmpdirEnvVar !== true || start.sandbox.excludeSlashTmp !== true ||
        !Array.isArray(start.sandbox.writableRoots) ||
        start.sandbox.writableRoots.some(root => typeof root !== 'string' || !path.isAbsolute(root) || !within(cwd, root)))) ||
      start.approvalPolicy !== 'never' || start.cwd !== cwd ||
      !Array.isArray(start.instructionSources) || (profile === adviceProfile && start.instructionSources.length !== 0) ||
      start.instructionSources.some(value => typeof value !== 'string' || !path.isAbsolute(value) || (!within(cwd, value) && !approved.includes(value)))) {
    throw new CoreError('ISOLATION_UNCONFIRMED', 'The host could not attest to an isolated workspace session.');
  }
  return start.thread.id;
}

export async function attestIsolation(home: string, cwd: string, model: string, binary: string, signal: AbortSignal,profile:IsolatedProfile,settings?:ModelSettings): Promise<void> {
  const rpc = await connectCodex({ signal }, isolationOptions(home, cwd, binary));
  try { await startIsolatedThread(rpc, cwd, model, profile,[],settings); }
  finally { await rpc.close(); }
}

export async function openThread(home:string,cwd:string,model:string,profile:IsolatedProfile,signal:AbortSignal,
  expectedBinary:string|undefined,approved:string[],settings:ModelSettings,
  emit:(event:import('@wombat/runtime').SessionEvent)=>void) {
  const events:NativeNotification[]=[];
  let onEvent:((method:string,params:unknown)=>void)|undefined;
  let turnId:string|undefined;
  let threadId:string;
  const publish=({method,params}:NativeNotification)=>{
    if (!turnId || !object(params) || params.threadId!==threadId || params.turnId!==turnId ||
        !object(params.item) || typeof params.item.id!=='string' || typeof params.item.type!=='string' ||
        !['item/started','item/completed'].includes(method)) return;
    emit({threadId,turnId,itemId:params.item.id,kind:params.item.type,phase:method==='item/started'?'started':'finished'});
  };
  const rpc=await connectCodex({signal},isolationOptions(home,cwd,expectedBinary),(method,params)=>{
    if (!['thread/tokenUsage/updated','item/completed','item/started','turn/completed'].includes(method)) return;
    if (events.length>=512) throw new CoreError('OUTPUT_LIMIT','Too many native events.');
    events.push({method,params});
    publish({method,params});
    onEvent?.(method,params);
  });
  try { threadId=await startIsolatedThread(rpc,cwd,model,profile,approved,settings); }
  catch(error) { await rpc.close(); throw error; }

  const result = (status: NativeTurn['status'], reason?: string): NativeTurn => ({
    usage: nativeUsage(events.flatMap(({method,params})=>method==='thread/tokenUsage/updated' && object(params) &&
      params.threadId===threadId && params.turnId===turnId && object(params.tokenUsage) ? [params.tokenUsage.total] : []).at(-1)),
    status, threadId, turnId, ...(reason ? { reason } : {}),
    events: events.filter(({ method, params }) => (method==='item/started' || method==='item/completed') && threadId && turnId && object(params) &&
      params.threadId === threadId && params.turnId === turnId),
  });
  async function send(input:object[]):Promise<NativeTurn> {
    events.length=0;
    turnId=undefined;
    try {
      const started = await rpc.request('turn/start', { threadId, input,effort:settings.effort,serviceTier:settings.speed==='fast'?'priority':undefined });
      if (!object(started) || !object(started.turn) || typeof started.turn.id !== 'string' || !started.turn.id || started.turn.id.length > 128) {
        return result('failed', 'NATIVE_PROTOCOL_ERROR');
      }
      turnId = started.turn.id;
      events.forEach(publish);
      const matches = (method: string, params: unknown) => method === 'turn/completed' && object(params) &&
        params.threadId === threadId && object(params.turn) && params.turn.id === turnId;
      const completed = events.find(event => matches(event.method, event.params))?.params ??
        await waitForCompletion(rpc.disconnectedWith, signal, notify => { onEvent = notify; }, matches);
      if (!object(completed) || !object(completed.turn)) return result('failed', 'NATIVE_PROTOCOL_ERROR');
      if (completed.turn.status === 'completed') return result('completed');
      if (completed.turn.status === 'interrupted') return result('interrupted', 'NATIVE_INTERRUPTED');
      return result('failed', 'NATIVE_TURN_FAILED');
    } catch (error) {
      if (signal.aborted) return result('aborted', 'CANCELLED');
      if (!(error instanceof CoreError)) throw error;
      return result(error.code === 'CODEX_DISCONNECTED' ? 'interrupted' : 'failed', error.code);
    }
  }
  return {send,close:rpc.close};
}

function waitForCompletion(disconnected: Promise<Error>, signal: AbortSignal,
  setObserver: (fn?: (method: string, params: unknown) => void) => void,
  matches: (method: string, params: unknown) => boolean): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const stop = () => { signal.removeEventListener('abort', abort); setObserver(undefined); };
    const abort = () => { stop(); reject(new CoreError('CANCELLED', 'The isolated session was interrupted.')); };
    setObserver((method, params) => {
      if (matches(method, params)) { stop(); resolve(params); }
    });
    disconnected.then(error => { stop(); reject(error); });
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });
}
