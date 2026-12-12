import path from 'node:path';
import { load, JSON_SCHEMA } from 'js-yaml';
import { parse as parseToml } from 'smol-toml';
import { ancestors, definition, evidence, lineAt, object, scopedPath } from '../infra/workspace-inventory.js';
import type { Evidence } from '@wombat/protocol';
import type { Files, Scope, Source, Subject } from '../infra/workspace-inventory.js';
import type { HostConfiguration as Configuration, Hook, SkillRoot } from './ports.js';
import { staticProfiles } from './static-profiles.js';

export function configuration(files: Files, scope: Scope): {
  records: Configuration[]; subjects: Subject[]; hooks: Hook[];
} {
  const settings = staticProfiles[scope.host].configuration;
  if (!settings) return { records: [], subjects: [], hooks: [] };
  const { files: names, fields, hookEvents: events, extraHook } = settings;
  const subjects: Subject[] = [], records: Configuration[] = [], hooks: Hook[] = [];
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
      subjects.push(definition('config.structure', file, status, status === 'invalid'
        ? 'Host configuration has invalid syntax.' : duplicateHandlingUnconfirmed ? 'The host interpretation of repeated JSON keys is unconfirmed.' : 'Host configuration could not be observed.'));
      const cause = file.source + '#';
      for (const rule of ['hook.definition', 'hook.target']) {
        subjects.push({ ...definition(rule, file, 'unknown', 'The hook declaration depends on this configuration.'), cause });
      }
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
    subjects.push(definition('config.structure', file, invalid ? 'invalid' : unsupported ? 'unknown' : 'present',
      invalid ? `Configuration field "${invalid}" has the wrong type.` :
        unsupported ? 'Recognized fields are valid. Extension fields are unconfirmed.' : 'Recognized configuration fields are valid.'));
    if (invalid === 'hooks') {
      subjects.push({ ...definition('hook.definition', file, 'unknown', 'The hook block cannot be inspected.'), cause: file.source + '#' });
      subjects.push({ ...definition('hook.target', file, 'unknown', 'The hook block cannot be inspected.'), cause: file.source + '#' });
      continue;
    }
    if (!object(value.hooks)) continue;
    let offset = 0;
    for (const [event, groups] of Object.entries(value.hooks)) {
      if (!Array.isArray(groups)) {
        hooks.push({ source: file, name: event, offset, valid: false, supported: events.has(event) });
        continue;
      }
      for (const [g, group] of groups.slice(0, 32).entries()) {
        if (!object(group) || (group.matcher !== undefined && typeof group.matcher !== 'string') || !Array.isArray(group.hooks)) {
          hooks.push({ source: file, name: `${event}/${g + 1}`, offset, valid: false, supported: events.has(event) });
          continue;
        }
        for (const [i, row] of group.hooks.slice(0, 32).entries()) {
          const command = object(row) && row.type === 'command' && typeof row.command === 'string' ? row.command : undefined;
          if (command && file.text) offset = Math.max(offset, file.text.indexOf(command, offset));
          const valid = object(row) && (row.type === 'command' ? Boolean(command?.trim()) :
            row.type === 'http' && extraHook === 'http' ? typeof row.url === 'string' :
              row.type === 'mcp_tool' && extraHook === 'mcp_tool' ? typeof row.server === 'string' && typeof row.tool === 'string' :
                ['prompt', 'agent'].includes(String(row.type)) && typeof row.prompt === 'string');
          hooks.push({ source: file, name: `${event}/${g + 1}/${i + 1}`, offset, command, valid, supported: events.has(event) });
          if (command) offset += command.length;
        }
      }
    }
  }
  return { records, subjects, hooks };
}

export function instructionSubjects(files: Files, scope: Scope, required: string[], config: ReturnType<typeof configuration>): {
  subjects: Subject[]; instructions: Source[];
} {
  const instructions: Source[] = [], subjects: Subject[] = [];
  const effective = new Set<string>(), equivalent = new Map<string, string>();
  const truncated = new Set<string>();
  const codex = scope.host === 'codex';
  const settings = config.records.find(record => record.source.source.endsWith('config.toml'));
  const budget = settings?.value.project_doc_max_bytes;
  const fallback = settings?.value.project_doc_fallback_filenames;
  const names = [...staticProfiles[scope.host].instructionFiles];
  if (codex && Array.isArray(fallback)) {
    names.push(...fallback.filter((name): name is string => typeof name === 'string' && /^[\w.-]+\.md$/i.test(name)));
  }
  const observed: Source[] = [];
  for (const directory of ancestors(scope.project, scope.cwd)) {
    const candidates = names.map(name => files.file(path.join(directory, name)));
    observed.push(...candidates);
    const selected = candidates.filter(file => file.text?.trim());
    for (const entry of codex ? selected.slice(0, 1) : selected) {
      const limit = typeof budget === 'number' ? budget : 32768;
      if (codex && Buffer.byteLength(entry.text ?? '') > limit) {
        truncated.add(entry.source);
        continue;
      }
      effective.add(entry.source);
      instructions.push(entry);
    }
    if (codex && selected[0]) for (const item of selected.slice(1)) {
      if (item.text === selected[0].text && effective.has(selected[0].source)) equivalent.set(item.source, selected[0].source);
    }
  }
  if (!required.length) {
    const uncertain = observed.filter(file => file.state === 'unknown');
    for (const file of uncertain) {
      subjects.push(definition('instruction.entry', file, 'unknown', 'The discovered instruction entry could not be checked.'));
    }
    if (instructions.length || !uncertain.length) {
      const file = instructions[0] ?? observed[0]!;
      subjects.push(definition('instruction.entry', file, instructions.length ? 'present' : 'irrelevant',
        instructions.length ? 'An applicable workspace instruction entry was found.' : 'No workspace instruction entry was required.'));
    }
  }
  for (const entry of required) {
    const target = scopedPath(scope.project, scope.project, entry);
    const file = target ? files.file(target) : { state: 'unknown' as const, source: entry, detail: 'Out of scope.' };
    const candidate = target && observed.find(item => item.source === target);
    const hasUncertainty = !candidate || (codex && config.subjects.some(subject =>
      subject.rule === 'config.structure' && (subject.state === 'invalid' || (subject.state === 'unknown' && settings === undefined)))) ||
      observed.some(item => path.dirname(item.source) === path.dirname(file.source) && item.state === 'unknown');
    const state = hasUncertainty ? 'unknown' : effective.has(file.source) || equivalent.has(file.source) ? 'present' :
      file.state === 'missing' ? 'missing' : 'shadowed';
    const message = state === 'present' ? 'The required or an equivalent instruction entry is selected.' :
      state === 'unknown' ? 'The required instruction entry selection is unconfirmed.' :
        state === 'missing' ? 'The required instruction entry is absent.' :
          truncated.has(file.source) ? 'The required entry exceeds the host byte budget.' : 'The required instruction entry is shadowed or empty.';
    const result = definition('instruction.entry', file, state, message, entry);
    if (equivalent.has(file.source)) result.evidence.push(evidence(files.file(equivalent.get(file.source)!)));
    subjects.push(result);
  }
  return { subjects, instructions };
}

export function skills(files: Files, scope: Scope, sourceRoots: string[]): {
  subjects: Subject[]; sources: Source[]; roots: SkillRoot[];
} {
  const sources: Source[] = [], subjects: Subject[] = [];
  const roots: SkillRoot[] = [];
  const manifests = new Set<string>();
  const dsh = scope.host === 'dsh';
  const codex = scope.host === 'codex';
  const folders = staticProfiles[scope.host].skillDirectories;
  const preferredRoot = path.join(scope.project, folders[0]);
  const directories = new Map<string, SkillRoot['origin']>();
  if (dsh) {
    for (const folder of folders) directories.set(path.join(scope.project, folder), 'host');
  } else {
    for (const base of ancestors(scope.project, scope.cwd)) directories.set(path.join(base, folders[0]), 'host');
  }
  for (const directory of sourceRoots) if (!directories.has(directory)) directories.set(directory, 'source');
  const nativeDshSkills = new Map<string, Source>();
  for (const [directory, origin] of directories) {
    const inventory = files.list(directory);
    roots.push({ host: scope.host, path: directory, origin, status: !inventory ? 'unconfirmed' :
      inventory.absent ? 'absent' : inventory.complete ? 'scanned' : 'partial' });
    if (!inventory || !inventory.complete || origin === 'source' && inventory.absent) {
      subjects.push(definition('skill.manifest', { source: directory, state: 'unknown', detail: 'Discovery scope is unreadable.' },
        'unknown', 'The Skill root could not be fully scanned.'));
    }
    const bundles = (inventory?.directories ?? []).map(name => ({ name, entry: path.join(name, 'SKILL.md') }));
    if (dsh && origin === 'host') {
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
      const requiredMetadata = codex || dsh;
      try {
        if (block) fields = load(block[1]!, { schema: JSON_SCHEMA });
        else if (!requiredMetadata && !file.text?.startsWith('---')) fields = {};
      } catch { /* Invalid metadata. */ }
      const metadata = object(fields) ? fields : undefined;
      const skillName = metadata?.name;
      const description = metadata?.description;
      const valid = metadata && (typeof description === 'string' && Boolean(description.trim()) &&
        (dsh || description.length <= 1024) || !requiredMetadata && description === undefined) &&
        (typeof skillName === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skillName) &&
          (dsh || skillName.length <= 64) && (!codex || skillName === name) || !requiredMetadata && skillName === undefined);
      const subject = definition('skill.manifest', file, file.state !== 'present' ? 'unknown' : valid ? 'present' : 'invalid',
        file.state !== 'present' ? 'The Skill manifest is unreadable.' : valid ? 'The Skill frontmatter is valid.' :
          'The Skill frontmatter or supported name and description is invalid.');
      if (dsh && origin === 'host' && valid && typeof skillName === 'string') {
        const previous = nativeDshSkills.get(skillName);
        if (directory === preferredRoot) nativeDshSkills.set(skillName, previous ?? file);
        else if (previous) {
          subject.message = 'The Skill frontmatter is valid. The DSH-specific project root takes precedence over this shared Skill.';
          subject.evidence.push(evidence(previous));
        }
      }
      subjects.push(subject);
      if (file.text) sources.push(file);
    }
  }
  return { subjects, sources, roots };
}

export function observedTask(files: Files, scope: Scope, hooks: Hook[], config: Configuration[], task: {
  hook?: string; requiredOperation?: string; permissionLimit?: string;
}, selected?: string): Subject[] {
  const source = selected && scope.host !== 'dsh' ? files.file(selected) : undefined;
  const input = source ? files.json(source) : undefined;
  const host = object(input) && object(input.hosts) ? input.hosts[scope.host] : undefined;
  const observed = object(input) && input.project === scope.project && input.cwd === scope.cwd && object(host) &&
    Boolean(scope.hostVersion) && host.version === scope.hostVersion ? host : undefined;
  const receipt = (detail: string) => source && observed ? [{ ...evidence(source), basis: 'host_observation' as const, detail }] : [];
  const result: Subject[] = [];
  if (task.hook) {
    const target = hooks.find(hook => hook.name === task.hook || hook.name.split('/')[0] === task.hook);
    const status = object(observed?.hooks) ? observed.hooks[task.hook] : undefined;
    const known = ['active', 'unregistered', 'disabled', 'untrusted'].includes(String(status));
    const state = status === 'active' ? 'present' : known && target ? 'blocked' : 'unknown';
    result.push({ rule: 'hook.activation', identity: 'task/hook/' + task.hook, state,
      message: state === 'unknown' ? 'The selected hook has no matching read-only registration or trust evidence.' : `Observed hook state: ${status}.`,
      evidence: [...(target ? [evidence(target.source)] : []), ...receipt('Selected version-bound hook observation.')],
    });
  }
  for (const [requirement, operation] of [[true, task.requiredOperation], [false, task.permissionLimit]] as const) {
    if (!operation) continue;
    const policy = object(observed?.permissions) ? observed.permissions[operation] : undefined;
    const decision = object(policy) && ['allow', 'deny', 'ask'].includes(String(policy.decision)) &&
      typeof policy.source === 'string' ? policy.decision : undefined;
    const state = decision === undefined || decision === 'ask' ? 'unknown' :
      (requirement && decision === 'deny') || (!requirement && decision === 'allow') ? 'blocked' : 'present';
    const configuredEvidence: Evidence[] = config.filter(item => Object.hasOwn(item.value, 'permissions') ||
      Object.hasOwn(item.value, 'sandbox_mode')).map(item => ({ ...evidence(item.source), detail: 'Static configuration only.' }));
    result.push({ rule: 'permission.task', identity: 'task/operation/' + (requirement ? 'required/' : 'limit/') + operation, state,
      message: decision === 'ask' ? 'The selected operation requires approval.' :
        decision ? `Observed effective policy: ${decision}.` : 'Effective policy is unconfirmed for the selected operation.',
      evidence: [...configuredEvidence, ...receipt(decision && object(policy) ? 'Observed policy source: ' + String(policy.source).slice(0, 240) : 'Selected policy observation.')],
      ...(decision === undefined ? {} : { approval: decision === 'ask' }),
    });
  }
  return result;
}
