import type { Finding } from '@wombat/protocol/contracts';
import { digest } from '@wombat/runtime';
import type { Rule } from '../ports/inspector.js';
import type {Scope} from '@wombat/workspace';
import type {Subject} from '../ports/inspector.js';

export function evaluate(scope:Scope,subject:Subject,definition:Rule):Finding {
  const rule=subject.rule;
  if (rule!==definition.id) throw new Error('Mismatched inspection rule');
  const evidence=Object.freeze(subject.evidence.map(item=>Object.freeze({...item})));
  const status=definition.judge(Object.freeze({state:subject.state,evidence}));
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
