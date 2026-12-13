import {operation} from '@wombat/runtime';
import type {Command} from '@wombat/protocol/contracts';

export const inspectionOperations={
  check: operation('inspection.inspect', 'Inspect the current workspace', 'check', 'CheckResult', 'read'),
  recheck: operation('inspection.recheck', 'Repeat a recorded check', 'recheck', 'CheckResult', 'read'),
  check_findings: operation('inspection.read', 'Read recorded findings', 'check_findings', 'CheckResult', 'read'),
};
export type InspectionRequest=Extract<Command,{action:keyof typeof inspectionOperations}>;
