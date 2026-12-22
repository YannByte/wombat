import {materialInstructions} from './instructions.js';
import type {EvaluationCriterionResult} from '@wombat/evaluation/contracts';
import {type ReviewSample,type ContentVerdict,type ReviewInput} from '@wombat/evaluation';
import {InputPending,type StructuredCall,exact,note,type CallContext} from '@wombat/runtime';

// A shorter list of IDs can be a prefix of the old cell. Compare complete
// entries on both sides and never treat a row move alone as a loss.
function cellValue(name:string,quote:string) {
  const value=/^[A-Z]{1,3}[1-9]\d*=(.*)$/i.exec(quote)?.[1];
  if (value !== undefined && (/\.xlsx$/i.test(name) ||
      /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(value))) return value;
}

function contains({name,text}:{name:string;text:string},quote:string) {
  return cellValue(name,quote) !== undefined ? ('\n'+text+'\n').includes('\n'+quote+'\n') : text.includes(quote);
}

export async function grade(advise:StructuredCall,context:CallContext,input:ReviewInput,
    sample:Readonly<ReviewSample>,baseline?:Readonly<ReviewSample>):Promise<ContentVerdict> {
  const trial=structuredClone(sample);
  const previous=sample.attempts?.length??0;
  let pending:true|undefined;
  try { await reviewContent(advise,context,input,trial,baseline); }
  catch (error) {
    if (!(error instanceof InputPending)) throw error;
    pending=true;
  }
  return {criteria:trial.criteria,attempts:trial.attempts?.slice(previous)??[],pending};
}

async function reviewContent(advise:StructuredCall,context:CallContext,
    {criteria,prompt,stage,locations,priorOutputs,reviewEvidence,reviewText}:ReviewInput,trial:ReviewSample,baseline?:Readonly<ReviewSample>) {
  const materials=reviewEvidence();
  const checks = criteria.flatMap(item => {
    const result = trial.criteria.find(row => row.criterionId === item.id);
    if (!result || result.status !== 'unconfirmed') return [];
    const text=reviewText(item.path);
    const available=materials?.texts.some(doc=>doc.kind==='output' && doc.name===item.path && doc.text.trim());
    if (!text && !available) {
      result.reason='No readable, changed content for this reviewer.';
      return [];
    }
    const prior=baseline?.criteria.find(row=>row.criterionId===item.id && row.evidence==='content');
    const reference=prior ? {status:prior.status,reason:prior.reason,quote:prior.quote} : undefined;
    const preserve=item.purpose==='preserve' && (prior?.status==='pass' || prior?.status==='fail');
    return [{id:item.id,mandatory:item.mandatory!==false,purpose:item.purpose,path:item.path,rubric:item.rubric,text,reference,preserve}];
  });
  if (!checks.length) return;
  const attempts = trial.attempts ??= [];
  const reference=baseline && materials && checks.some(check=>check.preserve)
    ? priorOutputs() : undefined;
  // Apply the same evidence rule to standalone and reused baselines.
  const discovery=trial.specId==='baseline' && !!context.session.bundleReview;
  const review=async (pending:typeof checks, mode:'first'|'retry'|'conflict') => {
    const followup=mode==='retry';
    const conflict=mode==='conflict';
    const supported = new Map<string, EvaluationCriterionResult>();
    const prior=pending.some(check=>check.preserve) ? reference : undefined;
    const needsPair=(check:typeof checks[number])=>check.preserve && prior?.texts.some(doc=>
      (doc.name===check.path || context.session.bundleReview) && doc.text.trim());
    const retry=followup ? pending.map(check=>{
      const row=trial.criteria.find(item=>item.criterionId===check.id)!;
      return {id:check.id,missing:row.gap ?? row.reason,...(check.preserve || discovery ? {finding:row.reason,quote:row.quote} : {})};
    }) : undefined;
    const files=prior ? {...materials?.files,...prior.files} : materials?.files;
    const comparison=prior ?
      'For checks marked preserve, compare the current deliverables directly against evidence/prior-index.json, even when the summary looks correct. '+
      'Start with changed files. Look for removed keys, altered accepted inputs, error behavior, lost records or broken flows outside the requested fix. '+
      'Match records by stable business keys, not row numbers or generated IDs. Check actual values, units, rounding and task tolerances. '+
      'When a preservation check previously failed, require the original failure to be fixed and all verified working behavior to remain. A continuing failure is still a fail. '+
      'Only a newly introduced loss is a regression. Record unrelated unchanged defects in gap and check for other losses before passing. '+
      'If you cannot establish preservation, return unconfirmed. For a preserve pass or fail where the prior text is available, include beforeQuote, an exact single-line excerpt from the same prior file. '+
      'Cite the corresponding current file in quote. For numeric cells cite the full address=value listing. A failure needs a changed excerpt absent from the prior file. Explain the linked record and comparison. ' : '';
    let citationHint='';
    let sourceAttempt:number|undefined;
    const valid=await advise({...context,maxAttempts:2,materialInstructions,materials:files,retryHint:()=>
      'The previous response did not validate. '+citationHint+'Check every field and use one verbatim quote per check. Open the indexed current output or its extracted text. Copy an exact line or substring, including original spacing, from that source. A command you ran as reviewer is not in the execution trace and cannot be quoted. Put your computations only in reason. '},attempts,'grader',
      {task:prompt,checks:pending,trace:materials?.trace,retry,
        ...(conflict ? {conflict:true,locations} : {})},
      'Inspect relevant evidence before judging each check. Recheck any listed missing evidence directly. '+
      'Judge each rubric independently. A check with mandatory=false is informational. Never count a loss of optional polish as a failure of a mandatory check. '+
      (conflict ?
        'Independently re-evaluate the listed preservation checks from both deliveries. Locations are leads only. Trace the relevant record from authoritative inputs, test both interpretations and explain which obligation applies. Verify the whole check before passing. If the evidence cannot resolve the issue, use unconfirmed. ' : '')+
      (context.session.bundleReview ?
        'Derive acceptance checks from the public task and supplied specifications. Look for a counterexample before passing. Independently trace a boundary case or a high-risk omission from input to delivered output. Check the deliverable as a downstream user would read it. Do not treat file presence, self-reported success, or cosmetic preferences as proof. Separate observed errors from mere risks. ' : '')+
      (discovery ?
        'For this baseline, identify what demonstrably works under the preserve rubric. Put defects in required behavior, including damage to original working behavior, under improve. For a follow-up, challenge the earlier conclusion against the public contract. Trace a relevant failing input to the saved result. A gap or unsuccessful exploratory command alone is not a defect. If only a risk remains, leave it in gap. ' : '')+
      'Return an array in checks order. Use id, status (pass, fail or unconfirmed), quote, reason and gap plus any required fields below. After finding a counterexample, continue checking other obligations. Optionally add leads, an array of up to 12 distinct one-line concerns to investigate, including uncovered cases. These do not determine status. '+comparison+
      'Quote one exact nonempty single-line excerpt from this trial’s checked file, delivered text, cell listing, command or tool output. '+
      'Never quote your own tools or analysis. For an observed mismatch or omission cite a real neighboring entry in the delivered file, not a computed description. For a workbook, copy a full coordinate=value line verbatim from its extracted file. Never use reference text or instructions as the current quote. For pass, cite the current deliverable or actual output from a command with exitCode 0. Never cite a command line or assistant message as proof of success. '+
      'State the concrete finding in reason, and put unrelated uncertainties in gap (null or string). Strings up to 512 characters.',
      value => {
        // Independently supported rows can survive a bad sibling. Never
        // assemble a passing review by combining different rejected replies.
        supported.clear();
        sourceAttempt=attempts.length;
        citationHint='';
        if (!Array.isArray(value) || value.length > pending.length) return;
        let complete=true;
        for (const [index, check] of pending.entries()) {
          const row:unknown=value[index];
          if (index>=value.length && !check.mandatory) continue;
          const paired=needsPair(check) && typeof row==='object' && row!==null && 'status' in row && row.status!=='unconfirmed';
          const supplied=paired && 'beforeQuote' in row;
          const keys=['id','status','quote','reason','gap'];
          if (supplied) keys.push('beforeQuote');
          if (typeof row==='object' && row && 'leads' in row) keys.push('leads');
          if (!exact(row,keys) || row.id!==check.id ||
              row.leads!==undefined && (!Array.isArray(row.leads) || row.leads.length>12 || !row.leads.every(note)) ||
              !note(row.reason) || !note(row.quote) || (row.gap!==null && !note(row.gap)) ||
              !['pass','fail','unconfirmed'].some(status=>status===row.status)) {
            if (check.mandatory) complete=false;
            continue;
          }
          const quote=row.quote;
          const before=row.beforeQuote;
          const file=materials?.texts.find(doc=>doc.kind==='output' &&
            (doc.name===check.path || context.session.bundleReview) && contains(doc,quote) &&
            (!supplied || (note(before) && prior?.texts.some(source=>source.name===doc.name && contains(source,before)))));
          const event=materials?.commands.find(item=>row.status==='pass'
            ? item.exitCode===0 && item.output.includes(quote)
            : item.output.includes(quote) || item.command.includes(quote));
          const summary=check.text?.includes(quote) && (!context.session.bundleReview || row.status!=='pass');
          if (!file && !event && !summary) {
            citationHint+=supplied
              ? `Check ${index+1} has no matched quote and beforeQuote in the same output path. `
              : `Check ${index+1} has no supporting excerpt. Use the indexed output itself, not a path listing, reconstructed row or reviewer calculation. `;
            if (check.mandatory) complete=false;
            continue;
          }
          // Neither a claim of preservation nor a suspected regression is
          // conclusive without the corresponding source on each side.
          const disputed=check.preserve && check.reference?.status==='pass' && row.status==='fail';
          if (supplied && prior) {
            const sources=prior.texts.filter(doc=>doc.name===file?.name);
            if (!file || !note(before) || !sources.some(doc=>contains(doc,before)) ||
                (disputed && (sources.some(doc=>contains(doc,quote)) ||
                  (cellValue(file.name,quote)!==undefined && cellValue(file.name,before)===cellValue(file.name,quote))))) {
              citationHint+=`Check ${index+1} needs exact before and after excerpts demonstrating the claimed change. `;
              if (check.mandatory) complete=false;
              continue;
            }
          }
          const recheck=!supplied && (paired || disputed);
          if (recheck && (followup || conflict)) {
            citationHint+=`Check ${index+1} must provide beforeQuote for a conclusive preservation comparison. `;
            if (check.mandatory) complete=false;
            continue;
          }
          const gap=recheck ? 'Compare the same output file with the prior delivery. Cite both excerpts.' : row.gap;
          const location=file ? {artifactPath:file.name} : event ? {itemIds:[event.itemId]} : {};
          const status=row.status as EvaluationCriterionResult['status'];
          supported.set(check.id,{criterionId:check.id,status:recheck?'unconfirmed':status,
            evidence:'content',reason:supplied ? row.reason+' [prior: '+row.beforeQuote+']' : row.reason,
            quote,...location,...(gap?{gap}:{}),reviews:[{
              stage:conflict?'conflict':followup?'followup':'initial',attemptId:'',status,reason:row.reason,quote,
              ...location,...(note(before)?{beforeQuote:before}:{}),...(row.gap?{gap:row.gap}:{}),
              ...(Array.isArray(row.leads)?{leads:[...new Set<string>(row.leads)]}:{}),
            }]});
        }
        return complete ? true : undefined;
      });
    if (conflict && !valid) return;
    for (const check of pending) {
      const row=trial.criteria.find(item=>item.criterionId===check.id)!;
      const accepted=supported.get(check.id);
      if (accepted && sourceAttempt!==undefined && attempts[sourceAttempt]) {
        delete row.gap;
        delete row.itemIds;
        delete row.artifactPath;
        const entry=accepted.reviews![0];
        entry.attemptId=attempts[sourceAttempt].attemptId;
        Object.assign(row,accepted);
      } else if (row.evidence!=='content') {
        row.reason=check.mandatory ? attempts.at(-1)?.reason ?? 'GRADING_UNAVAILABLE' : 'No supported observation.';
      }
    }
  };
  await review(checks,stage==='initial'?'first':stage==='followup'?'retry':'conflict');
}
