import {requireScorer} from '../ports/scorer.js';
import {CoreError,type RoleAttempt,type EvaluationTrial,type EvaluationCriterionResult as Row} from '@wombat/protocol/contracts';
import {digest,type CallContext} from '@wombat/runtime';
import type {ContentVerdict,DeterministicScorer,ContentScorer,ReviewSample} from '../ports/scorer.js';
import type {reviewMaterials} from './review-input.js';

function invalid():never {
  throw new CoreError('CHANGE_UNVERIFIED','Scorer output does not match the selected evidence.');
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

export function judgeTrial(scorer:Partial<DeterministicScorer>,...args:Parameters<DeterministicScorer['judge']>) {
  const [criteria,execution,artifacts]=args;
  const evidence=artifacts.map(({path,status,partial,sha256,bytes})=>({path,status,partial,sha256,bytes}));
  const rows=structuredClone(requireScorer(scorer,'judge')(structuredClone(criteria),structuredClone(execution),evidence));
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
            criterion.kind==='artifact' && criterion.expectedSha256 && artifact.sha256!==criterion.expectedSha256 && row.status==='pass' ||
            criterion.kind==='content' && artifact.status!=='missing') invalid();
      }
    }
    // The frozen plan owns the gate, including when a plugin returns a different flag.
    delete row.mandatory;
    if (criterion.mandatory===false) row.mandatory=false;
    return row;
  });
}

// Keep the paired baseline complete so that a repaired candidate can be compared.
export function failedGate(plan:import('@wombat/protocol/contracts').EvaluationPlan,trial:EvaluationTrial) {
  return !(plan.mode==='compare' && trial.specId==='baseline') &&
    plan.criteria.some(c=>c.mandatory!==false && c.kind!=='content' &&
      trial.criteria.some(row=>row.criterionId===c.id && row.status==='fail'));
}

export async function gradeTrial(scorer:Partial<ContentScorer>,context:CallContext,
    materials:ReturnType<typeof reviewMaterials>,trial:EvaluationTrial,base?:EvaluationTrial,
    checkpoint?:(patch:Required<Pick<EvaluationTrial,'criteria'|'attempts'>>)=>void) {
  const {plan}=materials;
  const criteria=plan.criteria.filter((c):c is Extract<typeof c,{kind:'content'}>=>c.kind==='content' &&
    trial.criteria.some(row=>row.criterionId===c.id && row.status==='unconfirmed'));
  if (!criteria.length) return;
  if (failedGate(plan,trial)) {
    const rows=trial.criteria.map(row=>criteria.some(c=>c.id===row.criterionId)?
      {...row,reason:'Review skipped because a required deterministic check failed.'}:row);
    return {patch:{criteria:rows,attempts:trial.attempts??[]},pending:undefined};
  }
  const bundle=!!context.session.bundleReview;
  if (!context.session.reviewFiles) throw new CoreError('CAPABILITY_UNAVAILABLE','The reviewer needs read-only evidence access.');
  const evidence=materials.reviewEvidence(trial,'trial',bundle);
  const prior=base && materials.priorOutputs(base,bundle);
  let attempts=structuredClone(trial.attempts??[]);
  const rows=structuredClone(trial.criteria);
  type Rule=typeof criteria[number];
  type Stage='initial'|'followup'|'conflict';
  const result=(c:Rule)=>rows.find(r=>r.criterionId===c.id)!;
  const original=(id:string)=>base?.criteria.find(r=>r.criterionId===id);
  const patch=()=>structuredClone({criteria:rows,attempts});
  const pending=()=>({pending:true as const,patch:patch()});
  const required=(c:Rule)=>c.mandatory!==false;
  async function review(stage:Stage,selected:Rule[]) {
    if (!selected.length || context.signal.aborted) return;
    const sample=(source:EvaluationTrial):ReviewSample=>structuredClone({
      specId:source.specId,attempts:source===trial?attempts:undefined,
      criteria:source===trial?selected.map(c=>stage==='conflict'
        ? {criterionId:c.id,status:'unconfirmed' as const,evidence:'insufficient' as const,reason:'Check the cited location.'}
        : result(c)):source.criteria.filter(row=>selected.some(c=>c.id===row.criterionId)),
    });
    const verdict=await requireScorer(scorer,'grade')(context,{
      stage,criteria:structuredClone(selected),prompt:materials.request.prompt,
      locations:stage==='conflict'?selected.map(c=>({id:c.id,quote:result(c).reviews?.at(-1)?.quote})):[],
      reviewText(name) {
        if (!selected.some(c=>c.path===name)) return invalid();
        return materials.reviewText(trial.trialId,trial.artifacts,name);
      },
      reviewEvidence:()=>structuredClone(evidence),priorOutputs:()=>structuredClone(prior),
    },sample(trial),base && sample(base));
    attempts=appendAttempts(attempts,verdict.attempts,'grader');
    if (!Array.isArray(verdict.criteria) || verdict.criteria.length!==selected.length) invalid();
    for (const [index,c] of selected.entries()) {
      const current=result(c);
      const row=structuredClone(verdict.criteria[index]);
      checked(row,c.id);
      const entry=row.reviews?.at(-1);
      if (row.evidence!=='content' || !entry || entry.stage!==stage) {
        if (row.status!=='unconfirmed') invalid();
        if (stage==='initial') current.reason=row.reason;
        continue;
      }
      const call=verdict.attempts.find(a=>a.attemptId===entry.attemptId);
      const output=evidence.texts.find(d=>d.kind==='output' && d.name===(row.artifactPath??c.path) && d.text.includes(entry.quote));
      const event=evidence.commands.find(item=>row.itemIds?.includes(item.itemId) &&
        (row.status==='pass'?item.exitCode===0 && item.output.includes(entry.quote)
          :item.output.includes(entry.quote) || item.command.includes(entry.quote)));
      const excerpt=!bundle && materials.reviewText(trial.trialId,trial.artifacts,c.path)?.includes(entry.quote);
      if (!call || !entry.reason?.trim() || !entry.quote?.trim() || row.quote!==entry.quote ||
          row.status!=='unconfirmed' && row.status!==entry.status ||
          row.artifactPath && row.artifactPath!==c.path && !bundle ||
          row.itemIds?.some(id=>!evidence.commands.some(item=>item.itemId===id)) ||
          !output && !event && !excerpt ||
          entry.beforeQuote && !prior?.texts.some(d=>d.name===(row.artifactPath??c.path) && d.text.includes(entry.beforeQuote!)) ||
          stage==='conflict' && (call.status!=='accepted' || row.status!=='unconfirmed' && !entry.beforeQuote)) invalid();
      row.reviews=[...current.reviews??[],entry];
      delete row.mandatory;
      if (!required(c)) row.mandatory=false;
      rows[rows.indexOf(current)]=row;
    }
    return verdict.pending;
  }

  // The owner schedules one pass at a time. A checkpoint includes any
  // outstanding dispute, so resumption cannot publish the initial loss.
  const fresh=criteria.filter(c=>!result(c).reviews?.length);
  if (await review('initial',fresh)) return pending();
  const discovery=plan.reviewPolicy.discovery && trial.specId==='baseline' && bundle;
  if (discovery && fresh.filter(required).every(c=>result(c).reviews?.length) &&
      fresh.some(c=>required(c) && c.purpose==='improve') &&
      fresh.some(c=>required(c) && (c.purpose==='improve'?result(c).status==='pass' && result(c).gap:result(c).status==='fail'))) {
    for (const c of fresh.filter(required)) {
      const row=result(c);
      if (c.purpose==='improve'?row.status==='pass':row.status==='fail') {
        row.status='unconfirmed';
        row.gap??='Check the quality finding against the observed failure to preserve working behavior.';
      }
    }
  }
  const followup=criteria.filter(c=>required(c) && result(c).status==='unconfirmed' &&
    result(c).reviews?.at(-1)?.stage==='initial' && !result(c).reviews?.at(-1)?.disputed);
  if (plan.reviewPolicy.followup && await review('followup',followup)) return pending();
  if (plan.reviewPolicy.conflict && trial.specId==='candidate' && base) {
    const improved=plan.criteria.some(c=>c.mandatory!==false && c.purpose==='improve' &&
      original(c.id)?.status==='fail' && rows.some(r=>r.criterionId===c.id && r.status==='pass'));
    const disputed=criteria.filter(c=>required(c) && c.purpose==='preserve' &&
      original(c.id)?.status==='pass' && (result(c).reviews?.at(-1)?.disputed || improved && result(c).status==='fail'));
    for (const c of disputed) {
      const row=result(c);
      const entry=row.reviews?.at(-1);
      if (!entry) invalid();
      entry.disputed=true;
      row.status='unconfirmed';
      row.reason='Independent preservation review required.';
      delete row.gap;
    }
    if (disputed.length) {
      checkpoint?.(patch());
      if (prior && await review('conflict',disputed)) return pending();
    }
  }
  return {patch:patch(),pending:undefined};
}
