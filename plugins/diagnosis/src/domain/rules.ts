import type { Finding } from '../contracts.js';
import { digest } from '@wombat/runtime';
import type { Rule } from './rule.js';
import type {Scope} from '@wombat/workspace';
import type {Subject} from './rule.js';

export function evaluate(scope:Scope,subject:Subject,definition:Rule):Finding {
  const rule=subject.rule;
  if (rule!==definition.id) throw new Error('Mismatched static rule');
  const evidence=Object.freeze(subject.evidence.map(item=>Object.freeze({...item})));
  const status=definition.judge(Object.freeze({state:subject.state,evidence}));
  return {
    id: digest(JSON.stringify([scope.project, scope.cwd, scope.agent, rule, subject.identity])),
    subject: subject.identity, rule, revision: definition.revision,
    agent: scope.agent, ...(scope.agentVersion ? { agentVersion: scope.agentVersion } : {}), cwd: scope.cwd, status,
    effect: definition.effect, maturity: definition.maturity, scope: definition.scope,
    severity: status === 'issue' ? (definition.effect === 'policy' ? 'warning' : 'error') : 'info',
    fact: {state:subject.state,...subject.observation,approval:subject.approval},
    message: subject.message, evidence: subject.evidence,
    ...(subject.cause ? { causedBy: subject.cause } : {}),
    ...(subject.approval === undefined ? {} : { approval: subject.approval }),
  };
}
