import {CoreError,type RoleAttempt,type EvaluationTrial,type EvaluationCriterionResult as Row} from '@wombat/protocol/contracts';
import {digest,type CallContext} from '@wombat/runtime';
import type {Evaluator,ReviewSample} from '../ports/evaluator.js';
import type {reviewMaterials} from './review-input.js';

function invalid():never {
  throw new CoreError('CHANGE_UNVERIFIED','Evaluator output does not match the selected evidence.');
}

export function appendAttempts(prior:RoleAttempt[],added:RoleAttempt[],role:'grader'|'comparator') {
  const ids=new Set(prior.map(a=>a.attemptId));
  if (!Array.isArray(added) || prior.length+added.length>65) invalid();
  for (const attempt of added) {
    if (!attempt || attempt.role!==role || !attempt.attemptId || ids.has(attempt.attemptId) ||
        !/^[a-f0-9]{64}$/.test(attempt.inputSha256) || !['accepted','rejected'].includes(attempt.status)) invalid();
    ids.add(attempt.attemptId);
  }
  return structuredClone([...prior,...added]);
}

function checked(row:Row,id:string) {
  if (!row || row.criterionId!==id || !['pass','fail','unconfirmed'].includes(row.status) ||
      typeof row.reason!=='string' || !row.reason.trim() ||
      (row.evidence==='insufficient' && row.status!=='unconfirmed')) invalid();
}

export function judgeTrial(evaluator:Pick<Evaluator,'judge'>,...args:Parameters<Evaluator['judge']>) {
  const [criteria,execution,artifacts]=args;
  const rows=structuredClone(evaluator.judge(...structuredClone(args)));
  if (!Array.isArray(rows) || rows.length!==criteria.length) invalid();
  return criteria.map((criterion,index)=>{
    const row=rows[index];
    checked(row,criterion.id);
    if (criterion.kind==='command') {
      const key=digest(criterion.command);
      const events=execution.commands.filter(event=>event.commandSha256===key);
      if (!['command','complete_trace','insufficient'].includes(row.evidence) ||
          row.itemIds?.some(id=>!events.some(event=>event.itemId===id)) ||
          row.evidence==='command' && !events.some(event=>event.phase==='finished' && event.exitCode!==undefined &&
            row.itemIds?.includes(event.itemId) && (row.status!=='pass'||event.exitCode===0)) ||
          row.evidence==='complete_trace' && (events.length || !execution.traceComplete || row.status!=='fail')) invalid();
    } else {
      if (row.artifactPath!==criterion.path || !['artifact','insufficient'].includes(row.evidence)) invalid();
      if (row.evidence==='artifact') {
        const artifact=artifacts.find(a=>a.path===criterion.path);
        if (!artifact || artifact.partial || execution.status!=='completed' ||
            artifact.status==='unreadable' || artifact.status==='unchanged' ||
            artifact.status==='missing' && row.status!=='fail' ||
            criterion.kind==='content' && artifact.status!=='missing') invalid();
      }
    }
    return row;
  });
}

export async function gradeTrial(evaluator:Pick<Evaluator,'grade'>,context:CallContext,
    materials:ReturnType<typeof reviewMaterials>,trial:EvaluationTrial,base?:EvaluationTrial) {
  const {plan}=materials;
  const criteria=plan.criteria.filter((c):c is Extract<typeof c,{kind:'content'}>=>c.kind==='content' &&
    trial.criteria.some(row=>row.criterionId===c.id && row.status==='unconfirmed'));
  if (!criteria.length) return;
  const sample=({specId,criteria:rows,attempts}:EvaluationTrial):ReviewSample=>
    structuredClone({specId,criteria:rows.filter(r=>criteria.some(c=>r.criterionId===c.id)),attempts});
  const bundle=!!context.session.bundleReview;
  const evidence=context.session.reviewFiles?materials.reviewEvidence(trial,'trial',bundle):undefined;
  const outputs=new Set(evidence?.texts.filter(doc=>doc.kind==='output').map(doc=>doc.name));
  const commands=new Set(evidence?.commands.map(command=>command.itemId));
  const verdict=await evaluator.grade(context,{
    prompt:materials.request.prompt,criteria:structuredClone(criteria),
    reviewText(name) {
      if (!criteria.some(c=>c.path===name)) return invalid();
      return materials.reviewText(trial.trialId,trial.artifacts,name);
    },
    reviewEvidence:()=>evidence,
    priorOutputs:()=>base && evidence ? materials.priorOutputs(base,bundle) : undefined,
  },sample(trial),base && sample(base));
  const rows=structuredClone(verdict.criteria);
  if (!Array.isArray(rows) || rows.length!==criteria.length) invalid();
  const replacements=new Map<string,Row>();
  for (const [i,c] of criteria.entries()) {
    const row=rows[i];
    checked(row,c.id);
    if (!['content','insufficient'].includes(row.evidence) ||
        row.evidence==='content' && !row.quote?.trim() ||
        row.itemIds?.some(id=>!commands.has(id)) ||
        row.artifactPath && row.artifactPath!==c.path && !(bundle && outputs.has(row.artifactPath))) invalid();
    replacements.set(c.id,row);
  }
  const attempts=appendAttempts(trial.attempts??[],verdict.attempts,'grader');
  return {pending:verdict.pending,patch:{criteria:trial.criteria.map(row=>replacements.get(row.criterionId)??row),attempts}};
}
