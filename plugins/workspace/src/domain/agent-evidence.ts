import { documentPath, evidence, nativeFact, object, type Source } from './workspace-inventory.js';
import type { ImportResolver, ImportFact, StaticAgentAdapter, TaskObservation } from '../ports/agent.js';
import { proseLines } from './markdown.js';

// Only agents with this receipt shape opt in. The adapter selects applicable
// configuration keys. Static configuration alone never proves activation.
export function observedTask(policyText: {
  configured(value: Record<string, unknown>): boolean;
  hook: string;
  observation: string;
  staticNote: string;
}): StaticAgentAdapter['observe'] {
  return (files, scope, hooks, config, task, selected) => {
    const source = selected ? files.file(selected) : undefined;
    const input = source ? files.json(source) : undefined;
    const agent = object(input) && object(input.agents) ? input.agents[scope.agent] : undefined;
    const observed =
      object(input) &&
      input.project === scope.project &&
      input.cwd === scope.cwd &&
      object(agent) &&
      Boolean(scope.agentVersion) &&
      agent.version === scope.agentVersion
        ? agent
        : undefined;
    const receipt = (detail: string) =>
      source && observed ? [{ ...evidence(source), basis: 'agent_observation' as const, detail }] : [];

    const result: TaskObservation[] = [];
    if (task.hook) {
      const target = hooks.find((hook) => hook.name === task.hook || hook.name.split('/')[0] === task.hook);
      const status = object(observed?.hooks) ? observed.hooks[task.hook] : undefined;
      result.push({
        kind: 'hook',
        name: task.hook,
        declared: !!target,
        status:
          status === 'active' || status === 'unregistered' || status === 'disabled' || status === 'untrusted'
            ? status
            : undefined,
        evidence: [...(target ? [evidence(target.source)] : []), ...receipt(policyText.hook)],
      });
    }
    const configuredEvidence = config
      .filter((item) => policyText.configured(item.value))
      .map((item) => ({ ...evidence(item.source), detail: policyText.staticNote }));
    for (const operation of task.operations) {
      if (!operation) continue;
      const policy = object(observed?.permissions) ? observed.permissions[operation] : undefined;
      const value = object(policy) && typeof policy.source === 'string' ? policy.decision : undefined;
      const decision = value === 'allow' || value === 'deny' || value === 'ask' ? value : undefined;
      result.push({
        kind: 'policy',
        operation,
        decision,
        evidence: [
          ...configuredEvidence,
          ...receipt(
            decision && object(policy)
              ? 'Observed policy source: ' + String(policy.source).slice(0, 240)
              : policyText.observation,
          ),
        ],
      });
    }
    return result;
  };
}

export function instructionImports(label: string, links = false): ImportResolver {
  return (files, project, roots) => {
    const facts: ImportFact[] = [];
    const sources = [...roots];
    const visited = new Set<string>();
    const scan = (file: Source, stack: string[]) => {
      if (visited.has(file.source) || file.text === undefined) return;
      visited.add(file.source);
      let index = 0;
      for (const [i, candidate] of proseLines(file.text).entries()) {
        const line = i + 1;
        const targets: string[] = [];
        const plain = links
          ? candidate.replace(/@\[[^\]]*\]\(([^)\s]+)\)/g, (_, target: string) => {
              targets.push(target);
              return ' ';
            })
          : candidate;
        for (const match of plain.matchAll(/(?:^|\s)@([^\s,;)]+)/g)) {
          if (/[./$~]/.test(match[1])) targets.push(match[1]);
        }
        for (const name of targets) {
          const target = /^[\w./-]+$/.test(name) ? documentPath(project, file, name) : undefined;
          const next = target ? files.file(target) : undefined;
          const cycle = target && [...stack, file.source].includes(target);
          const atLimit = stack.length >= 4;
          const state = cycle ? 'invalid' : atLimit || !next ? 'unknown' : next.state;
          const item = nativeFact(
            file,
            state,
            cycle
              ? 'The ' + label + ' chain contains a cycle.'
              : state === 'missing'
                ? 'The ' + label + ' target is absent.'
                : state === 'present'
                  ? 'The ' + label + ' target is readable.'
                  : 'The ' + label + ' requires more scope, approval, or evidence.',
            String(++index),
            line,
          );
          if (next) item.evidence.push(evidence(next));
          facts.push({ ...item, from: file.source, target: next, locator: 'import/' + index });
          if (next && state === 'present' && /\.md$/i.test(next.source) && !visited.has(next.source)) {
            sources.push(next);
            scan(next, [...stack, file.source]);
          }
        }
      }
    };
    roots.forEach((root) => scan(root, []));
    return { facts, sources };
  };
}
