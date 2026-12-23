import {CoreError} from '@wombat/runtime/contracts';

// Validate before dispatch. Empty lists have no row to inspect and writes cannot be retried safely.
const cases='caseId revision title tags caseType target status health stalePaths';
const item=cases+' project origin createdAt updatedAt provenance targetExisted requires inputMode inputs prompt criteria blind probes';
const task='kind project taskId prompt agent origin sourceRef recordedAt materials gaps selected';
const lesson='kind outputVersion project lessons catalog conflicts gap impact comparisons';
const suite='kind project suiteRunId suite mode agent models effectiveScope userFiles status reason rows summary estimatedSessions maxSessions sessions trialTimeoutMs timeoutMs elapsedMs usage changeId revision runState sourceSuiteRunId methodSha256 interactionSha256 reduction effort speed reviewerAgent reviewerEffort reviewerSpeed reviewerModel needs segmentId assemblySha256 executionScopeSha256 outcomes omitted';
const evaluation='kind plan run improvement outcomes';
const improvement='kind project method methodRevision explorationId assemblySha256 verification gaps lessons decision source preview reuse observations status segmentId reason runState handoff attempts candidates selection diff outputVersion planId completedSteps nominations controls pendingSelection baseline budget sessions elapsedMs batches';
const change='executionScopeSha256 undoScopeSha256 outputVersion kind changeId revision activeRevision activationVersion project path origin baseline goal parents lessonUses verification beforeHash afterHash diff checkEvidence status receiptId files treeSha256 unverifiedPaths';
const shapes:Record<string,string>={
  'case list':cases+' id','case show':item,'case save':item,
  'task list':'taskId recordedAt title','task import':task,'task show':task,
  'lesson list':'lessonId revision topic status basis','lesson review':lesson,'lesson suggest':lesson,'lesson confirm':lesson,'lesson test':lesson,
  'suite create':'kind suite project workspace cases item draft attempts gap exportPath hint','suite run':suite,
  'suite results':'caseId title revision repetition status outcome failed reason environmentError trials criteria usage',
  'suite diff':'caseId repetition before after',compare:evaluation,apply:change,undo:change,
  report:'comparison snapshot tasks diff evidence gaps regressions criticalRegressions assemblySha256 candidates activationVersion changeId decision revision unverifiedPaths maxSessions models agent summary id state stage trial reason lessons evaluationId runId unit side execution verdict planned executed passed failed conclusive unconfirmed passRate complete sessions elapsedMs usage attempts verification selection',
  eval:suite+' '+cases,improve:improvement+' '+evaluation+' '+cases,
};
export function outputFields(command:string,fields?:string,brief=false) {
  if (fields===undefined) return;
  const allowed=brief?'id state reason runId handoff outcomes':shapes[command]??[suite,evaluation,improvement].join(' ');
  const keys=new Set(allowed.split(' '));
  const selected=new Set(fields.split(',').map(field=>field.trim()));
  for (const field of selected) if (!keys.has(field))
    throw new CoreError('INVALID_DEFINITION','Invalid output field.',{field:field||'--fields'});
  return selected;
}
