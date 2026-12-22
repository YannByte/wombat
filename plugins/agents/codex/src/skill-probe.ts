import { CoreError } from '@wombat/runtime/contracts';
import { object } from '@wombat/workspace';
import type { NativeSkill, SkillDiscovery } from '@wombat/runtime';
import path from 'node:path';
import { connectCodex } from './rpc.js';
import { isolatedVersion, isolationConfig, isolationOptions, prepareIsolation, skillProbeProfile } from './isolated-session.js';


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

const skillConfig = isolationConfig(skillProbeProfile, 'read');
export const codexSkills: SkillDiscovery = {
  prepare: home => prepareIsolation(home, skillConfig),
  version: isolatedVersion,
  list: listNativeSkills,
};
