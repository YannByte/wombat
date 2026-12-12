import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { CoreError } from '@wombat/protocol';
import { object } from '../../infra/workspace-inventory.js';
import { within } from '../../infra/workspace-files.js';
import type { SkillProbeCase, NativeSkill, SkillObservation, SkillEvaluationHost } from '../ports.js';
import { connectCodex } from './rpc.js';
import { nativeVersion, type CodexOptions } from './process.js';

export const skillProbeProfile = 'wombat_skill_read';
const windowsRoot = process.env.SystemRoot ?? 'C:\\Windows';
const shellPath = process.platform === 'win32' ? path.join(windowsRoot, 'System32') + path.delimiter + windowsRoot :
  '/usr/bin:/bin:/usr/sbin:/sbin';
const skillProbeConfig = [
  'default_permissions = "' + skillProbeProfile + '"',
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
  '[permissions.' + skillProbeProfile + '.filesystem]',
  '":minimal" = "read"',
  '":workspace_roots" = { "." = "read" }',
  '[permissions.' + skillProbeProfile + '.network]',
  'enabled = false',
  '',
].join('\n');


function options(home: string, cwd: string): CodexOptions {
  const env: NodeJS.ProcessEnv = { HOME: home, USERPROFILE: home, TMPDIR: home, TEMP: home, TMP: home };
  for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'LANG', 'LC_ALL', 'OPENAI_API_KEY', 'CODEX_API_KEY',
    'HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY', 'NO_PROXY', 'NODE_USE_ENV_PROXY'] as const) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  return { codexHome: home, cwd, env, codexTimeoutMs: 15000 };
}

function skillProbeVersion(home: string, cwd: string, signal: AbortSignal): Promise<string> {
  return nativeVersion({ signal }, options(home, cwd));
}

async function listNativeSkills(home: string, cwd: string, signal: AbortSignal):
  Promise<{ skills: NativeSkill[]; parseErrors: boolean }> {
  const rpc = await connectCodex({ signal }, options(home, cwd));
  try {
    const response = await rpc.request('skills/list', { cwds: [cwd], forceReload: true });
    if (!object(response) || !Array.isArray(response.data)) throw new CoreError('NATIVE_PROTOCOL_ERROR', 'Invalid native Skill discovery.');
    const entries = response.data.filter(value => object(value) && value.cwd === cwd);
    const entry: unknown = entries.length === 1 ? entries[0] : null;
    if (!object(entry) || !Array.isArray(entry.skills) || !Array.isArray(entry.errors)) {
      throw new CoreError('NATIVE_PROTOCOL_ERROR', 'Native Skill discovery omitted the workspace.');
    }
    const skills: NativeSkill[] = [];
    for (const raw of entry.skills) {
      if (!object(raw) || typeof raw.name !== 'string' || typeof raw.path !== 'string' || !path.isAbsolute(raw.path) ||
          typeof raw.enabled !== 'boolean') throw new CoreError('NATIVE_PROTOCOL_ERROR', 'Invalid native Skill metadata.');
      skills.push({ name: raw.name, path: raw.path, enabled: raw.enabled });
    }
    return { skills, parseErrors: entry.errors.length > 0 };
  } finally { await rpc.close(); }
}

async function probeNativeSkill(home: string, cwd: string, model: string, skill: NativeSkill | undefined,
  contents: string | null, task: SkillProbeCase, signal: AbortSignal): Promise<SkillObservation> {
  const notifications: { method: string; params: unknown }[] = [];
  let acceptNotification: ((method: string, params: unknown) => void) | undefined;
  const rpc = await connectCodex({ signal }, options(home, cwd), (method, params) => {
    if (method !== 'item/completed' && method !== 'item/started' && method !== 'turn/completed') return;
    if (notifications.length >= 512) throw new CoreError('OUTPUT_LIMIT', 'Too many native events.');
    notifications.push({ method, params });
    acceptNotification?.(method, params);
  });
  let threadId: string | undefined;
  let turnId: string | undefined;
  try {
    const start = await rpc.request('thread/start', { cwd, model, ephemeral: true });
    if (!object(start) || !object(start.thread) || typeof start.thread.id !== 'string' ||
        !start.thread.id || start.thread.ephemeral !== true) {
      return { evidence: 'unavailable', reason: 'Native host did not confirm an ephemeral session.' };
    }
    threadId = start.thread.id;
    if (!object(start.activePermissionProfile) || start.activePermissionProfile.id !== skillProbeProfile ||
        !object(start.sandbox) || start.sandbox.type !== 'readOnly' || start.sandbox.networkAccess !== false ||
        start.approvalPolicy !== 'never' || start.model !== model || start.cwd !== cwd ||
        !Array.isArray(start.instructionSources) ||
        start.instructionSources.some(value => typeof value !== 'string' || !path.isAbsolute(value) || !within(cwd, value))) {
      return { evidence: 'unavailable', threadId, reason: 'Native host could not attest to the selected isolation, model, or instruction scope.' };
    }
    if (task.kind === 'explicit' && !skill) return { evidence: 'unavailable', threadId, reason: 'Target Skill is unavailable for explicit invocation.' };
    const input: object[] = [{ type: 'text', text: task.prompt }];
    if (task.kind === 'explicit' && skill) input.push({ type: 'skill', name: skill.name, path: skill.path });
    const started = await rpc.request('turn/start', { threadId, input });
    if (!object(started) || !object(started.turn) || typeof started.turn.id !== 'string' || !started.turn.id) {
      return { evidence: 'unavailable', threadId, reason: 'Native host did not confirm the requested turn.' };
    }
    turnId = started.turn.id;
    const matchesCompletion = (method: string, params: unknown) => method === 'turn/completed' && object(params) &&
      params.threadId === threadId && object(params.turn) && params.turn.id === turnId;
    let completed = notifications.find(event => matchesCompletion(event.method, event.params))?.params;
    if (!completed) {
      completed = await new Promise<unknown>((resolve, reject) => {
        const abort = () => { stop(); reject(new CoreError('CANCELLED', 'Skill verification was interrupted.')); };
        const timer = setTimeout(() => { stop(); reject(new CoreError('CODEX_TIMEOUT', 'Skill verification timed out.')); }, 30000);
        const stop = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); acceptNotification = undefined; };
        acceptNotification = (method, params) => {
          if (matchesCompletion(method, params)) { stop(); resolve(params); }
        };
        rpc.disconnectedWith.then(error => { stop(); reject(error); });
        signal.addEventListener('abort', abort, { once: true });
        if (signal.aborted) abort();
      });
    }
    const scope = { threadId, turnId };
    if (!object(completed) || !object(completed.turn) || completed.turn.status !== 'completed') {
      return { evidence: 'unavailable', ...scope, reason: 'Native turn did not complete.' };
    }
    let complete = true, sawAssistant = false;
    const commands = new Set<string>();
    for (const { method, params } of notifications) {
      if (!object(params) || params.threadId !== threadId || params.turnId !== turnId || !object(params.item)) continue;
      const item = params.item;
      if (item.type === 'commandExecution' && typeof item.id === 'string') {
        if (method === 'item/started') commands.add(item.id);
        if (method !== 'item/completed') continue;
        commands.delete(item.id);
        if (skill && contents !== null && item.exitCode === 0 && item.status === 'completed' &&
            Array.isArray(item.commandActions) && item.commandActions.some(action => object(action) && action.type === 'read' &&
              typeof action.path === 'string' && path.resolve(cwd, action.path) === skill.path) &&
            typeof item.aggregatedOutput === 'string' && item.aggregatedOutput.trimEnd() === contents.trimEnd()) {
          return { evidence: 'native_read', ...scope, itemId: item.id };
        }
        // A command may have read the target through an unrecognized mechanism.
        complete = false;
      } else if (item.type === 'agentMessage' && method === 'item/completed') sawAssistant = true;
      else if (!['userMessage', 'agentMessage', 'reasoning', 'plan'].some(type => type === item.type)) complete = false;
    }
    return complete && sawAssistant && !commands.size && task.kind !== 'explicit' ? { evidence: 'complete_observation', ...scope } :
      { evidence: 'unavailable', ...scope, reason: 'The host events did not establish the target Skill read or a complete negative observation.' };
  } catch (error) {
    if (signal.aborted) throw error;
    if (!(error instanceof CoreError)) throw error;
    return { evidence: 'unavailable', threadId, turnId, reason: error.code };
  } finally { await rpc.close(); }
}

export const codexSkillEvaluation: SkillEvaluationHost = {
  prepare(home) {
    writeFileSync(path.join(home, 'config.toml'), skillProbeConfig, { mode: 0o600, flag: 'wx' });
  },
  version: skillProbeVersion,
  list: listNativeSkills,
  observe: probeNativeSkill,
};
