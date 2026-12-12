import path from 'node:path';
import { CoreError } from '@wombat/protocol';
import { object } from '../../infra/workspace-inventory.js';
import { within } from '../../infra/workspace-files.js';
import type { SkillProbeCase, NativeSkill, SkillObservation, SkillEvaluationHost } from '../ports.js';
import { connectCodex } from './rpc.js';
import { isolatedTurn, isolatedVersion, isolationConfig, isolationOptions, prepareIsolation, skillProbeProfile } from './isolated-session.js';


async function listNativeSkills(home: string, cwd: string, signal: AbortSignal):
  Promise<{ skills: NativeSkill[]; parseErrors: boolean }> {
  const rpc = await connectCodex({ signal }, isolationOptions(home, cwd));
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
  if (task.kind === 'explicit' && !skill) return { evidence: 'unavailable', reason: 'Target Skill is unavailable for explicit invocation.' };
  const input: object[] = [{ type: 'text', text: task.prompt }];
  if (task.kind === 'explicit' && skill) input.push({ type: 'skill', name: skill.name, path: skill.path });
  const turn = await isolatedTurn(home, cwd, model, input, skillProbeProfile, AbortSignal.any([signal, AbortSignal.timeout(30000)]));
  if (signal.aborted) throw new CoreError('CANCELLED', 'Skill verification was interrupted.');
  const scope = { usage:turn.usage, threadId: turn.threadId, turnId: turn.turnId };
  if (turn.status !== 'completed') return { evidence: 'unavailable', ...scope, reason: turn.reason };
  let complete = true, sawAssistant = false;
  const commands = new Set<string>();
  for (const { method, params } of turn.events) {
    if (!object(params) || !object(params.item)) continue;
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
}

const skillConfig = isolationConfig(skillProbeProfile, 'read');
export const codexSkillEvaluation: SkillEvaluationHost = {
  prepare: home => prepareIsolation(home, skillConfig),
  version: isolatedVersion,
  list: listNativeSkills,
  observe: probeNativeSkill,
};
