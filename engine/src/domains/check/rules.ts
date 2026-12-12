import type { Finding } from '@wombat/protocol';
import { digest } from '../../infra/workspace-files.js';
import type { Scope, Subject } from '../../infra/workspace-inventory.js';

type Definition = { revision: string; effect: Finding['effect']; maturity: Finding['maturity']; scope: Finding['scope']; facts: string };
export const catalog = {
  'config.structure':    { revision: '1', effect: 'defect', maturity: 'documented', scope: 'workspace', facts: 'parsed host settings' },
  'instruction.entry':   { revision: '2', effect: 'defect', maturity: 'documented', scope: 'workspace', facts: 'precedence and workspace file inventory' },
  'instruction.import':  { revision: '1', effect: 'defect', maturity: 'documented', scope: 'workspace', facts: 'native imports and target locations' },
  'skill.manifest':      { revision: '2', effect: 'defect', maturity: 'documented', scope: 'workspace', facts: 'discovery and frontmatter' },
  'skill.reference':     { revision: '2', effect: 'defect', maturity: 'static', scope: 'workspace', facts: 'required materials and target locations' },
  'workflow.entry':      { revision: '2', effect: 'defect', maturity: 'static', scope: 'workspace', facts: 'literal workflow references and package scripts' },
  'hook.definition':     { revision: '1', effect: 'defect', maturity: 'documented', scope: 'workspace', facts: 'parsed hook declarations' },
  'hook.target':          { revision: '1', effect: 'defect', maturity: 'documented', scope: 'workspace', facts: 'literal hook references and package scripts' },
  'hook.activation':     { revision: '1', effect: 'policy', maturity: 'observed', scope: 'task', facts: 'read-only host registration observation' },
  'permission.task':     { revision: '1', effect: 'policy', maturity: 'documented', scope: 'task', facts: 'operation and effective policy provenance' },
} as const satisfies Record<string, Definition>;
export type Rule = keyof typeof catalog;
export const isRule = (value: string): value is Rule => Object.hasOwn(catalog, value);

export function evaluate(scope: Scope, subject: Subject): Finding {
  const rule = subject.rule;
  if (!isRule(rule)) throw new Error('Unregistered rule');
  const definition = catalog[rule];
  const status = subject.state === 'present' ? 'pass' : subject.state === 'irrelevant' ? 'not_applicable' :
    subject.state === 'unknown' ? 'unconfirmed' : 'issue';
  return {
    id: digest(JSON.stringify([scope.project, scope.cwd, scope.host, rule, subject.identity])),
    subject: subject.identity, rule, revision: definition.revision,
    host: scope.host, ...(scope.hostVersion ? { hostVersion: scope.hostVersion } : {}), cwd: scope.cwd, status,
    effect: definition.effect, maturity: definition.maturity, scope: definition.scope,
    severity: status === 'issue' ? (definition.effect === 'policy' ? 'warning' : 'error') : 'info',
    message: subject.message, evidence: subject.evidence,
    ...(subject.cause ? { causedBy: subject.cause } : {}),
    ...(subject.approval === undefined ? {} : { approval: subject.approval }),
  };
}
