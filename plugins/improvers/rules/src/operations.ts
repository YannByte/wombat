import {operation} from '@wombat/runtime';
import type {Command} from '@wombat/protocol/contracts';

export const rulesOperations={
  check: operation('rules.check', 'Inspect the current workspace', 'check', 'CheckResult', 'read'),
  recheck: operation('rules.recheck', 'Repeat a recorded check', 'recheck', 'CheckResult', 'read'),
  check_findings: operation('rules.read', 'Read recorded findings', 'check_findings', 'CheckResult', 'read'),
};
export type RulesRequest=Extract<Command,{action:keyof typeof rulesOperations}>;
