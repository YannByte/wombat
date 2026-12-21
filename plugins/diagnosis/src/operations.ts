import {operation} from '@wombat/runtime';
import type {Command} from '@wombat/protocol/contracts';

export const diagnosisOperations={
  diagnose:{...operation('diagnosis.run','Inspect workspace and selected evidence','diagnose','DiagnosisResult','read','model'),
    effectsFor:(input:object)=>'model' in input&&input.model!==undefined?['read','model'] as const:['read'] as const},
  diagnosis_issues:operation('diagnosis.issues','List saved issues','diagnosis_issues','DiagnosisResult','read'),
  diagnosis_show:operation('diagnosis.show','Read saved evidence','diagnosis_show','DiagnosisResult','read'),
  diagnosis_draft:operation('diagnosis.draft','Preview verification','diagnosis_draft','DiagnosisResult','read'),
  diagnosis_recheck:operation('diagnosis.recheck','Repeat static checks','diagnosis_recheck','CheckResult','read'),
  check: operation('diagnosis.check', 'Inspect the current workspace', 'check', 'CheckResult', 'read'),
  recheck: operation('diagnosis.static-recheck', 'Repeat a recorded check', 'recheck', 'CheckResult', 'read'),
  check_findings: operation('diagnosis.findings', 'Read recorded findings', 'check_findings', 'CheckResult', 'read'),
};
export type DiagnosisRequest=Extract<Command,{action:keyof typeof diagnosisOperations}>;
