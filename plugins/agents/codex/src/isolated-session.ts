import {componentRuns,nativeActivity,verifyHooks,type Installation} from './session-components.js';
import {desktopTransport} from './desktop-transport.js';
import {codexBinary,loginMode} from './login.js';
import {listModels} from './models.js';
import {nativeUsage} from './usage.js';
import type {SessionUsage as Usage} from '@wombat/runtime';
import type { ModelSettings } from '@wombat/runtime';
import { CoreError } from '@wombat/runtime/contracts';
import { object } from '@wombat/workspace';
import { digest, within } from '@wombat/runtime';
import { lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { connectCodex } from './rpc.js';
import { nativeVersion, type CodexOptions } from './process.js';

export const skillProbeProfile = 'wombat_skill_read';
export const adviceProfile = 'wombat_advice_read';
export const trialProfile = 'wombat_trial_write';
const windowsRoot = process.env.SystemRoot ?? 'C:\\Windows';
const shellPath = process.platform === 'win32' ? path.join(windowsRoot, 'System32') + path.delimiter + windowsRoot :
  '/usr/bin:/bin:/usr/sbin:/sbin';

export function isolationConfig(profile: string, access: 'read' | 'write', tools?:{dir:string;read:string[]},installed?:Installation): string {
  if (installed && access!=='write') throw new CoreError('ISOLATION_UNCONFIRMED','No components in read-only sessions.');
  return [
    'default_permissions = "' + profile + '"',
    'approval_policy = "never"',
    'cli_auth_credentials_store = "file"',
    'web_search = "disabled"',
    'allow_login_shell = false',
    'shell_environment_policy.inherit = "none"',
    'shell_environment_policy.set = { PATH = ' + JSON.stringify(tools?tools.dir+path.delimiter+shellPath:shellPath) + ' }',
    // Ephemeral threads have no persisted history to fork. This only specifies
    // how to delegate when the task or Harness calls for it.
    ...installed?.roles.size?['developer_instructions = '+JSON.stringify(
      'This is an ephemeral session. When delegating, use spawn_agent with fork_turns="none" and the exact named agent_type. '+
      'Send a self-contained assignment with the relevant workspace paths. Do not fork history. '+
      'Wait for the child to finish with its verdict in its final response. A progress message is not a completed turn.')]:[],
    '[features]',
    'hooks = '+!!installed?.hook,
    'multi_agent = '+!!installed?.roles.size,
    'apps = false',
    'plugins = false',
    'shell_snapshot = false',
    ...installed?.config??[],
    '[permissions.' + profile + '.filesystem]',
    '":minimal" = "read"',
    ...tools?[tools.dir,...tools.read].map(file=>JSON.stringify(file)+' = "read"'):[],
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
    'HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY', 'NO_PROXY', 'NODE_USE_ENV_PROXY',
    'https_proxy', 'http_proxy', 'all_proxy', 'no_proxy'] as const) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  return { codexHome: home, cwd, env, codexTimeoutMs: 15000, codexBinaryPath: expectedBinary };
}

export function isolatedVersion(home: string, cwd: string, signal: AbortSignal): Promise<string> {
  return nativeVersion({ signal }, isolationOptions(home, cwd));
}

// The native service can retry a lost stream until the outer deadline.
// Retain only the category and the IDs needed to match this turn.
function failureCode(error:unknown){
  const info=object(error)?error.codexErrorInfo:undefined;
  const category=typeof info==='string'?info:object(info)?Object.keys(info)[0]:undefined;
  return category&&['usageLimitExceeded','unauthorized','badRequest','modelCap','serverOverloaded',
    'httpConnectionFailed','responseStreamConnectionFailed','responseStreamDisconnected','contextWindowExceeded'].includes(category)
    ?category:undefined;
}

type NativeNotification = { method: string; params: unknown };
export type NativeTurn = {
  status: 'completed' | 'failed' | 'interrupted' | 'aborted';
  events: NativeNotification[];
  componentRuns?:import('@wombat/runtime').SessionTurn['componentRuns'];
  usage: Usage;
  threadId?: string;
  turnId?: string;
  reason?: string;
  failure?:string;
};

type IsolatedProfile = typeof skillProbeProfile | typeof trialProfile | typeof adviceProfile;
type CodexRpc = Awaited<ReturnType<typeof connectCodex>>;

function requireLogin(binary=codexBinary()) {
  if (loginMode(binary)==='signed_out') throw new CoreError('LOGIN_REQUIRED','Sign in through Codex or configure an API key.');
}

export async function availableModels(home:string,cwd:string,signal:AbortSignal) {
  requireLogin();
  prepareIsolation(home,isolationConfig(adviceProfile,'read'));
  const rpc=await connectCodex({signal},isolationOptions(home,cwd));
  try { return await listModels(rpc); }
  finally { await rpc.close(); }
}

// Only publish relative identities for files reported by the native thread, before the task runs.
export function observedSources(cwd:string, approved:string[], sources:unknown[]) {
  const records:{path:string;sha256:string}[]=[];
  if (sources.length>64) throw new CoreError('ISOLATION_UNCONFIRMED','Too many instruction sources.');
  for (const file of sources) {
    if (typeof file!=='string' || !path.isAbsolute(file) || (!within(cwd,file) && !approved.includes(file)))
      throw new CoreError('ISOLATION_UNCONFIRMED','Unapproved instruction source.');
    const stat=lstatSync(file);
    if (!stat.isFile() || stat.size>1024*1024 || realpathSync(file)!==file)
      throw new CoreError('ISOLATION_UNCONFIRMED','Unverified instruction source.');
    const relative=within(cwd,file)?path.relative(cwd,file):'.codex/'+path.relative(path.join(cwd,'..','agent'),file);
    records.push({path:relative.split(path.sep).join('/'),sha256:digest(readFileSync(file))});
  }
  return records;
}

async function startIsolatedThread(rpc: CodexRpc, cwd: string, model: string, profile: IsolatedProfile, approved:string[] = [],
  settings:ModelSettings={}) {
  // A native thread must attest the exact model and tier even if discovery succeeded.
  if (settings.effort || settings.speed) {
    const selected=(await listModels(rpc)).find(item=>item.model===model);
    if (!selected || settings.effort && !selected.efforts.includes(settings.effort) ||
        settings.speed && selected.fast==='unsupported')
      throw new CoreError('MODEL_PROFILE_UNSUPPORTED','The Agent does not offer the requested settings.');
  }
  const {effort,speed}=settings;
  const serviceTier=speed==='fast'?'priority':undefined;
  const start = await rpc.request('thread/start', { cwd, model, ephemeral: true,serviceTier,
    config:effort?{model_reasoning_effort:effort}:undefined });
  if (!object(start) || !object(start.thread) || typeof start.thread.id !== 'string' ||
      !start.thread.id || start.thread.id.length > 128 || start.thread.ephemeral !== true) {
    throw new CoreError('ISOLATION_UNCONFIRMED', 'The agent could not attest to an isolated workspace session.');
  }
  if (start.model !== model || effort && start.reasoningEffort!==effort || serviceTier && start.serviceTier!==serviceTier)
    throw new CoreError('MODEL_PROFILE_UNCONFIRMED','The agent did not confirm the requested model settings.');
  const writable = profile === trialProfile;
  if (!object(start.activePermissionProfile) || start.activePermissionProfile.id !== profile ||
      !object(start.sandbox) || start.sandbox.type !== (writable ? 'workspaceWrite' : 'readOnly') ||
      start.sandbox.networkAccess !== false ||
      (writable && (start.sandbox.excludeTmpdirEnvVar !== true || start.sandbox.excludeSlashTmp !== true ||
        !Array.isArray(start.sandbox.writableRoots) ||
        start.sandbox.writableRoots.some(root => typeof root !== 'string' || !path.isAbsolute(root) || !within(cwd, root)))) ||
      start.approvalPolicy !== 'never' || start.cwd !== cwd ||
      !Array.isArray(start.instructionSources) || (profile === adviceProfile && start.instructionSources.length !== 0)) {
    throw new CoreError('ISOLATION_UNCONFIRMED', 'The agent could not attest to an isolated workspace session.');
  }
  return {id:start.thread.id,instructionSources:observedSources(cwd,approved,start.instructionSources),actual:{agent:'codex' as const,model:start.model,
    effort:typeof start.reasoningEffort==='string'?start.reasoningEffort:undefined,
    serviceTier:typeof start.serviceTier==='string'?start.serviceTier:undefined}};
}

export async function attestIsolation(home: string, cwd: string, model: string, binary: string, signal: AbortSignal,profile:IsolatedProfile,settings?:ModelSettings): Promise<void> {
  requireLogin(binary);
  const options=isolationOptions(home,cwd,binary);
  const rpc = await connectCodex({signal},profile===adviceProfile?await desktopTransport(options,signal):options);
  try { await startIsolatedThread(rpc, cwd, model, profile,[],settings); }
  finally { await rpc.close(); }
}

export async function openThread(home:string,cwd:string,model:string,profile:IsolatedProfile,signal:AbortSignal,
  expectedBinary:string|undefined,approved:string[],settings:ModelSettings,
  emit:(event:import('@wombat/runtime').SessionEvent)=>void,installed?:Installation) {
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
  requireLogin(expectedBinary);
  const options=isolationOptions(home,cwd,expectedBinary);
  const transport=profile===adviceProfile?await desktopTransport(options,signal):options;
  const rpc=await connectCodex({signal},transport,(method,params)=>{
    if(method==='error'){
      if(!object(params)||typeof params.threadId!=='string'||typeof params.turnId!=='string')return;
      const failure=failureCode(params.error);
      if(!failure)return;
      params={threadId:params.threadId,turnId:params.turnId,failure};
    }else if (!['thread/started','hook/completed','thread/tokenUsage/updated','item/completed','item/started','turn/completed'].includes(method)) return;
    if (events.length>=512) throw new CoreError('OUTPUT_LIMIT','Too many native events.');
    events.push({method,params});
    publish({method,params});
    onEvent?.(method,params);
  });
  let opened:Awaited<ReturnType<typeof startIsolatedThread>>;
  try {
    if (installed?.hook) await verifyHooks(rpc,installed.hook,cwd);
    opened=await startIsolatedThread(rpc,cwd,model,profile,approved,settings);
    threadId=opened.id;
    if (installed?.hook) await verifyHooks(rpc,installed.hook,cwd,threadId);
  }
  catch(error) { await rpc.close(); throw error; }

  const result = (status: NativeTurn['status'], reason?: string): NativeTurn => ({
    usage: nativeUsage(events.flatMap(({method,params})=>method==='thread/tokenUsage/updated' && object(params) &&
      params.threadId===threadId && params.turnId===turnId && object(params.tokenUsage) ? [params.tokenUsage.total] : []).at(-1)),
    status, threadId, turnId, ...(reason ? { reason } : {}),
    failure:status==='completed'?undefined:events.flatMap(({method,params})=>method==='error'&&object(params)&&
      params.threadId===threadId&&params.turnId===turnId&&typeof params.failure==='string'?[params.failure]:[]).at(-1),
    events: events.filter(({ method, params }) => (method==='item/started' || method==='item/completed') && threadId && turnId && object(params) &&
      params.threadId === threadId && params.turnId === turnId),
  });
  async function send(input:object[]):Promise<NativeTurn> {
    if (turnId) events.length=0;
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
      if (completed.turn.status === 'completed') {
        // A wait can return on a message while the child is still working.
        // Keep the original trial deadline and never infer success from wait.
        const parentTurn=turnId;
        const settled=()=>!nativeActivity(events,threadId,parentTurn).pending;
        if (installed?.roles.size && !settled()) {
          const deadline=AbortSignal.timeout(15000);
          try {
            await waitForCompletion(rpc.disconnectedWith,AbortSignal.any([signal,deadline]),
              notify=>{onEvent=notify;},settled);
          } catch (error) {
            if (!deadline.aborted || signal.aborted) throw error;
          }
        }
        const reply=result('completed');
        if (installed) reply.componentRuns=await componentRuns(rpc,installed,events,threadId,turnId);
        return reply;
      }
      if (completed.turn.status === 'interrupted') return result('interrupted', 'NATIVE_INTERRUPTED');
      const failed=result('failed','NATIVE_TURN_FAILED');
      failed.failure=failureCode(completed.turn.error)??failed.failure;
      return failed;
    } catch (error) {
      if (signal.aborted) return result('aborted', 'CANCELLED');
      if (!(error instanceof CoreError)) throw error;
      return result(error.code === 'CODEX_DISCONNECTED' ? 'interrupted' : 'failed', error.code);
    }
  }
  return {send,close:rpc.close,actual:opened.actual,instructionSources:opened.instructionSources};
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
