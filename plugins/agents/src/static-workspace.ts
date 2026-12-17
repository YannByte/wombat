import {
  ancestors, nativeFact, evidence, lineAt, object, scopedPath, type Files, type Hook,
  type AgentConfiguration as Configuration, type Scope, type SkillRoot, type Source, type NativeFact, type TaskObservation, type InstructionDiscovery,
} from '@wombat/workspace';
import type { Evidence } from '@wombat/protocol/contracts';
import path from 'node:path';
import { load, JSON_SCHEMA } from 'js-yaml';
import { parse as parseToml } from 'smol-toml';
import type {Surface} from './surface.js';

export function configuration(profile:Surface,files: Files, scope: Scope): {
  records: Configuration[]; facts: NativeFact[]; hooks: Hook[];
} {
  const settings = profile.configuration;
  if (!settings) return { records: [], facts: [], hooks: [] };
  const { files: names, fields, hookEvents: events, extraHook } = settings;
  const facts: NativeFact[] = [], records: Configuration[] = [], hooks: Hook[] = [];
  for (const name of names) {
    const file = files.file(path.join(scope.project, name));
    if (file.state === 'missing') continue;
    let value: unknown;
    let duplicateHandlingUnconfirmed = false;
    if (file.text !== undefined) {
      try {
        if (name.endsWith('.toml')) value = parseToml(file.text);
        else {
          value = files.json(file);
          if (value !== undefined) {
            try { load(file.text, { schema: JSON_SCHEMA }); }
            catch { duplicateHandlingUnconfirmed = true; }
          }
        }
      } catch { value = undefined; }
    }
    if (!object(value) || duplicateHandlingUnconfirmed) {
      const status = file.state === 'present' && !duplicateHandlingUnconfirmed ? 'invalid' : 'unknown';
      facts.push(nativeFact(file, status, status === 'invalid'
        ? 'Agent configuration has invalid syntax.' : duplicateHandlingUnconfirmed ? 'The agent interpretation of repeated JSON keys is unconfirmed.' : 'Agent configuration could not be observed.'));
      continue;
    }
    const invalid = Object.entries(fields).find(([key, type]) => {
      if (!Object.hasOwn(value, key)) return false;
      const part = value[key];
      return type === 'object' ? !object(part) : type === 'array' ? !Array.isArray(part) ||
        part.some(item => typeof item !== 'string') : typeof part !== type ||
        (key === 'project_doc_max_bytes' && (!Number.isSafeInteger(part) || (part as number) < 0));
    })?.[0];
    records.push({ value, source: file, ...(invalid ? { invalid } : {}) });
    const unsupported = Object.keys(value).some(key => !Object.hasOwn(fields, key) && key !== '$schema');
    facts.push(nativeFact(file, invalid ? 'invalid' : unsupported ? 'unknown' : 'present',
      invalid ? `Configuration field "${invalid}" has the wrong type.` :
        unsupported ? 'Recognized fields are valid. Extension fields are unconfirmed.' : 'Recognized configuration fields are valid.'));
    if (invalid === 'hooks' || !object(value.hooks)) continue;
    let offset = 0;
    for (const [event, groups] of Object.entries(value.hooks)) {
      if (!Array.isArray(groups)) {
        hooks.push({ source: file, name: event, offset, target:profile.hookTarget('',scope,event), valid: false, supported: events.has(event) });
        continue;
      }
      for (const [g, group] of groups.slice(0, 32).entries()) {
        if (!object(group) || (group.matcher !== undefined && typeof group.matcher !== 'string') || !Array.isArray(group.hooks)) {
          hooks.push({ source: file, name: `${event}/${g + 1}`, offset, target:profile.hookTarget('',scope,event), valid: false, supported: events.has(event) });
          continue;
        }
        for (const [i, row] of group.hooks.slice(0, 32).entries()) {
          const command = object(row) && row.type === 'command' && typeof row.command === 'string' ? row.command : undefined;
          if (command && file.text) offset = Math.max(offset, file.text.indexOf(command, offset));
          const valid = object(row) && (row.type === 'command' ? Boolean(command?.trim()) :
            row.type === 'http' && extraHook === 'http' ? typeof row.url === 'string' :
              row.type === 'mcp_tool' && extraHook === 'mcp_tool' ? typeof row.server === 'string' && typeof row.tool === 'string' :
                ['prompt', 'agent'].includes(String(row.type)) && typeof row.prompt === 'string');
          hooks.push({ source: file, name: `${event}/${g + 1}/${i + 1}`, offset, command, target:profile.hookTarget(command??'',scope,event), valid, supported: events.has(event) });
          if (command) offset += command.length;
        }
      }
    }
  }
  return { records, facts, hooks };
}

export function discoverInstructions(profile:Surface,files: Files, scope: Scope, config: ReturnType<typeof configuration>): InstructionDiscovery {
  const instructions:Source[]=[];
  const effective = new Set<string>(), equivalent = new Map<string, string>();
  const truncated = new Set<string>();
  const firstOnly = profile.firstInstruction;
  const settings = config.records.find(record => record.source.source.endsWith('config.toml'));
  const budget = settings?.value.project_doc_max_bytes;
  const fallback = settings?.value.project_doc_fallback_filenames;
  const names = [...profile.instructionFiles];
  if (firstOnly && Array.isArray(fallback)) {
    names.push(...fallback.filter((name): name is string => typeof name === 'string' && /^[\w.-]+\.md$/i.test(name)));
  }
  const observed: Source[] = [];
  for (const directory of ancestors(scope.project, scope.cwd)) {
    const candidates = names.map(name => files.file(path.join(directory, name)));
    observed.push(...candidates);
    // An unreadable higher-priority entry may shadow the first readable one.
    const unknown = firstOnly ? candidates.findIndex(file => file.state === 'unknown') : -1;
    const selected = (unknown < 0 ? candidates : candidates.slice(0, unknown)).filter(file => file.text?.trim());
    for (const entry of firstOnly ? selected.slice(0, 1) : selected) {
      const limit = typeof budget === 'number' ? budget : 32768;
      if (firstOnly && Buffer.byteLength(entry.text ?? '') > limit) {
        truncated.add(entry.source);
        continue;
      }
      effective.add(entry.source);
      instructions.push(entry);
    }
    if (firstOnly && selected[0]) for (const item of selected.slice(1)) {
      if (item.text === selected[0].text && effective.has(selected[0].source)) equivalent.set(item.source, selected[0].source);
    }
  }
  // A broken Hook file does not affect instruction precedence.
  const uncertain = !!firstOnly && (settings ? !!settings.invalid :
    config.facts.some(item => item.evidence[0]?.source.endsWith('config.toml')));
  const dependencies=firstOnly && settings && (Array.isArray(fallback) || typeof budget==='number')?[settings.source]:[];
  return {instructions,observed,equivalent,truncated,uncertain,dependencies};
}

export function skills(profile:Surface,files: Files, scope: Scope, sourceRoots: string[]): {
  facts: NativeFact[]; sources: Source[]; roots: SkillRoot[];
} {
  const sources: Source[] = [], facts: NativeFact[] = [];
  const roots: SkillRoot[] = [];
  const manifests = new Set<string>();
  const projectRoots = profile.projectRoots;
  const requireFolderName = profile.requireFolderName;
  const folders = profile.skillDirectories;
  const preferredRoot = path.join(scope.project, folders[0]);
  const directories = new Map<string, SkillRoot['origin']>();
  if (projectRoots) {
    for (const folder of folders) directories.set(path.join(scope.project, folder), 'agent');
  } else {
    for (const base of ancestors(scope.project, scope.cwd)) directories.set(path.join(base, folders[0]), 'agent');
  }
  for (const directory of sourceRoots) if (!directories.has(directory)) directories.set(directory, 'source');
  const nativeDshSkills = new Map<string, Source>();
  for (const [directory, origin] of directories) {
    const inventory = files.list(directory);
    roots.push({ agent: scope.agent, path: directory, origin, status: !inventory ? 'unconfirmed' :
      inventory.absent ? 'absent' : inventory.complete ? 'scanned' : 'partial' });
    if (!inventory || !inventory.complete || origin === 'source' && inventory.absent) {
      facts.push(nativeFact({ source: directory, state: 'unknown', detail: 'Discovery scope is unreadable.' },
        'unknown', 'The Skill root could not be fully scanned.'));
    }
    const bundles = (inventory?.directories ?? []).map(name => ({ name, entry: path.join(name, 'SKILL.md') }));
    if (projectRoots && origin === 'agent') {
      for (const name of (inventory?.files ?? []).filter(name => name.endsWith('.md')).sort()) {
        bundles.push({ name: path.basename(name, '.md'), entry: name });
      }
    }
    for (const { name, entry } of bundles) {
      const file = files.file(path.join(directory, entry));
      if (file.state === 'missing' || manifests.has(file.source)) continue;
      manifests.add(file.source);
      let fields: unknown;
      const block = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(file.text ?? '');
      const requiredMetadata = requireFolderName || projectRoots;
      try {
        if (block) fields = load(block[1]!, { schema: JSON_SCHEMA });
        else if (!requiredMetadata && !file.text?.startsWith('---')) fields = {};
      } catch { /* Invalid metadata. */ }
      const metadata = object(fields) ? fields : undefined;
      const skillName = metadata?.name;
      const description = metadata?.description;
      const valid = metadata && (typeof description === 'string' && Boolean(description.trim()) &&
        (projectRoots || description.length <= 1024) || !requiredMetadata && description === undefined) &&
        (typeof skillName === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skillName) &&
          (projectRoots || skillName.length <= 64) && (!requireFolderName || skillName === name) || !requiredMetadata && skillName === undefined);
      const subject = nativeFact(file, file.state !== 'present' ? 'unknown' : valid ? 'present' : 'invalid',
        file.state !== 'present' ? 'The Skill manifest is unreadable.' : valid ? 'The Skill frontmatter is valid.' :
          'The Skill frontmatter or supported name and description is invalid.');
      if (projectRoots && origin === 'agent' && valid && typeof skillName === 'string') {
        const previous = nativeDshSkills.get(skillName);
        if (directory === preferredRoot) nativeDshSkills.set(skillName, previous ?? file);
        else if (previous) {
          subject.detail = 'The Skill frontmatter is valid. The DSH-specific project root takes precedence over this shared Skill.';
          subject.evidence.push(evidence(previous));
        }
      }
      facts.push(subject);
      if (file.text) sources.push(file);
    }
  }
  return { facts, sources, roots };
}

export function observedTask(profile:Surface,files: Files, scope: Scope, hooks: Hook[], config: Configuration[], task: {
  hook?: string; operations:readonly string[];
}, selected?: string): TaskObservation[] {
  const source = selected && profile.observations ? files.file(selected) : undefined;
  const input = source ? files.json(source) : undefined;
  const agent = object(input) && object(input.agents) ? input.agents[scope.agent] : undefined;
  const observed = object(input) && input.project === scope.project && input.cwd === scope.cwd && object(agent) &&
    Boolean(scope.agentVersion) && agent.version === scope.agentVersion ? agent : undefined;
  const receipt = (detail: string) => source && observed ? [{ ...evidence(source), basis: 'agent_observation' as const, detail }] : [];
  const result: TaskObservation[] = [];
  if (task.hook) {
    const target = hooks.find(hook => hook.name === task.hook || hook.name.split('/')[0] === task.hook);
    const status = object(observed?.hooks) ? observed.hooks[task.hook] : undefined;
    result.push({kind:'hook',name:task.hook,declared:!!target,
      status:status==='active'||status==='unregistered'||status==='disabled'||status==='untrusted'?status:undefined,
      evidence: [...(target ? [evidence(target.source)] : []), ...receipt('Selected version-bound hook observation.')],
    });
  }
  for (const operation of task.operations) {
    if (!operation) continue;
    const policy = object(observed?.permissions) ? observed.permissions[operation] : undefined;
    const value=object(policy)&&typeof policy.source==='string'?policy.decision:undefined;
    const decision=value==='allow'||value==='deny'||value==='ask'?value:undefined;
    const configuredEvidence: Evidence[] = config.filter(item => Object.hasOwn(item.value, 'permissions') ||
      Object.hasOwn(item.value, 'sandbox_mode')).map(item => ({ ...evidence(item.source), detail: 'Static configuration only.' }));
    result.push({kind:'policy',operation,decision,
      evidence: [...configuredEvidence, ...receipt(decision && object(policy) ? 'Observed policy source: ' + String(policy.source).slice(0, 240) : 'Selected policy observation.')],
    });
  }
  return result;
}
