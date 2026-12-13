import type {InspectionFacts,Subject} from '@wombat/inspection';
import {group,rule} from './rule.js';

export const permissions=group(
  rule('permission.task','permissions',{ revision: '1', effect: 'policy', maturity: 'documented', scope: 'task', facts: 'operation and effective policy provenance' },
    permissionsForTask),
);

function permissionsForTask({observations,task}:InspectionFacts['permissions']) {
  const findings:Subject[]=[];
  for (const [required,operation] of [[true,task.requiredOperation],[false,task.permissionLimit]] as const) {
    if (!operation) continue;
    const policy=observations.find(item=>item.operation===operation);
    const decision=policy?.decision;
    const state=!decision || decision==='ask'?'unknown':(decision==='allow')===required?'present':'blocked';
    findings.push({rule:'permission.task',identity:'task/operation/'+(required?'required/':'limit/')+operation,
      state,evidence:policy?.evidence??[],...(decision?{approval:decision==='ask'}:{}),
      message:decision==='ask'?'The selected operation requires approval.':decision?'Observed effective policy: '+decision+'.':
        'Effective policy is unconfirmed for the selected operation.'});
  }
  return findings;
}
