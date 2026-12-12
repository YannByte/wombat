import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { CoreError } from '@wombat/protocol';
import { object } from '../../infra/workspace-inventory.js';
import { nativeUsage, type Usage } from '../../infra/trial-usage.js';
import { within } from '../../infra/workspace-files.js';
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
type NativeTurn = {
  status: 'completed' | 'failed' | 'interrupted' | 'aborted';
  events: NativeNotification[];
  usage: Usage;
  threadId?: string;
  turnId?: string;
  reason?: string;
};

type IsolatedProfile = typeof skillProbeProfile | typeof trialProfile | typeof adviceProfile;
type CodexRpc = Awaited<ReturnType<typeof connectCodex>>;

async function startIsolatedThread(rpc: CodexRpc, cwd: string, model: string, profile: IsolatedProfile, approved:string[] = []): Promise<string> {
  const start = await rpc.request('thread/start', { cwd, model, ephemeral: true });
  if (!object(start) || !object(start.thread) || typeof start.thread.id !== 'string' ||
      !start.thread.id || start.thread.id.length > 128 || start.thread.ephemeral !== true) {
    throw new CoreError('ISOLATION_UNCONFIRMED', 'The host could not attest to an isolated workspace session.');
  }
  const writable = profile === trialProfile;
  if (!object(start.activePermissionProfile) || start.activePermissionProfile.id !== profile ||
      !object(start.sandbox) || start.sandbox.type !== (writable ? 'workspaceWrite' : 'readOnly') ||
      start.sandbox.networkAccess !== false ||
      (writable && (start.sandbox.excludeTmpdirEnvVar !== true || start.sandbox.excludeSlashTmp !== true ||
        !Array.isArray(start.sandbox.writableRoots) ||
        start.sandbox.writableRoots.some(root => typeof root !== 'string' || !path.isAbsolute(root) || !within(cwd, root)))) ||
      start.approvalPolicy !== 'never' || start.model !== model || start.cwd !== cwd ||
      !Array.isArray(start.instructionSources) || (profile === adviceProfile && start.instructionSources.length !== 0) ||
      start.instructionSources.some(value => typeof value !== 'string' || !path.isAbsolute(value) || (!within(cwd, value) && !approved.includes(value)))) {
    throw new CoreError('ISOLATION_UNCONFIRMED', 'The host could not attest to an isolated workspace session.');
  }
  return start.thread.id;
}

export async function attestTrialIsolation(home: string, cwd: string, model: string, binary: string, signal: AbortSignal): Promise<void> {
  const rpc = await connectCodex({ signal }, isolationOptions(home, cwd, binary));
  try { await startIsolatedThread(rpc, cwd, model, trialProfile); }
  finally { await rpc.close(); }
}

export async function isolatedTurn(home: string, cwd: string, model: string, input: object[],
  profile: IsolatedProfile, signal: AbortSignal, expectedBinary?: string, approved:string[] = []): Promise<NativeTurn> {
  const events: NativeNotification[] = [];
  let onEvent: ((method: string, params: unknown) => void) | undefined;
  let threadId: string | undefined;
  let turnId: string | undefined;
  let rpc: Awaited<ReturnType<typeof connectCodex>> | undefined;
  const result = (status: NativeTurn['status'], reason?: string): NativeTurn => ({
    usage: nativeUsage(events.flatMap(({method,params})=>method==='thread/tokenUsage/updated' && object(params) &&
      params.threadId===threadId && params.turnId===turnId && object(params.tokenUsage) ? [params.tokenUsage.total] : []).at(-1)),
    status, threadId, turnId, ...(reason ? { reason } : {}),
    events: events.filter(({ method, params }) => method !== 'thread/tokenUsage/updated' && threadId && turnId && object(params) &&
      params.threadId === threadId && params.turnId === turnId),
  });
  try {
    rpc = await connectCodex({ signal }, isolationOptions(home, cwd, expectedBinary), (method, params) => {
      if (method !== 'thread/tokenUsage/updated' && method !== 'item/completed' && method !== 'item/started' && method !== 'turn/completed') return;
      if (events.length >= 512) throw new CoreError('OUTPUT_LIMIT', 'Too many native events.');
      events.push({ method, params });
      onEvent?.(method, params);
    });
    threadId = await startIsolatedThread(rpc, cwd, model, profile, approved);

    const started = await rpc.request('turn/start', { threadId, input });
    if (!object(started) || !object(started.turn) || typeof started.turn.id !== 'string' || !started.turn.id || started.turn.id.length > 128) {
      return result('failed', 'NATIVE_PROTOCOL_ERROR');
    }
    turnId = started.turn.id;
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
  } finally { await rpc?.close(); }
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
