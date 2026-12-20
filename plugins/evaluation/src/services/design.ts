import type {Evaluator} from '../ports/evaluator.js';
import {invalid} from './records.js';

// The method chooses the design. Only explicit constraints and executable
// invariants are checked here. No default is filled in before the call.
export function taskDesign(method:Pick<Evaluator,'task'>,input:Parameters<Evaluator['task']>[0]) {
  const design=structuredClone(method.task({...input}));
  const {variants,reviewPolicy}=design;
  const {mode,reuseBaseline,probe,content,blind}=input;
  if (!Array.isArray(variants) || new Set(variants).size!==variants.length ||
      variants.some(v=>v!=='baseline' && v!=='candidate') ||
      variants.includes('baseline')!==(mode!=='candidate' && !reuseBaseline) ||
      variants.includes('candidate')!==(mode!=='baseline') ||
      design.content!==(content && !probe) || design.blind!==(blind && !probe && mode==='compare') ||
      !reviewPolicy || [reviewPolicy.discovery,reviewPolicy.followup,reviewPolicy.conflict].some(v=>typeof v!=='boolean'||v&&!design.content) ||
      reviewPolicy.conflict && (mode!=='compare' || !reuseBaseline && variants[0]!=='baseline'))
    throw invalid('The evaluation method changed the requested variants or review scope.');
  return design;
}

export function suiteDesign(method:Pick<Evaluator,'suite'>,input:Parameters<Evaluator['suite']>[0]) {
  const design=structuredClone(method.suite({...input}));
  const {models,pairing,reduction}=design;
  const upgrade=input.mode==='model_upgrade';
  if (!Array.isArray(models) || !['model','harness','single'].includes(pairing) || !['mean','all'].includes(reduction) ||
      (pairing==='model')!==upgrade || (pairing==='harness')!==input.change ||
      models.some(m=>typeof m!=='string'||!m.trim()) ||
      (upgrade?models.length!==2 || models[0]!==input.baselineModel || models[1]!==input.candidateModel || models[0]===models[1]
        :models.length!==1 || models[0]!==input.model))
    throw invalid('The method changed the requested experiment.');
  return design;
}

export function caseDesign(method:Pick<Evaluator,'case'>,input:Parameters<Evaluator['case']>[0]) {
  const {metric,repetitions,purpose,threshold}=method.case({...input});
  if (!['activation','task_pass'].includes(metric) || (metric==='activation')!==(input.caseType==='skill_trigger') ||
      ![1,3,5].includes(repetitions) || input.repetitions!==undefined && input.repetitions!==repetitions ||
      !['preserve','improve','observe'].includes(purpose) || input.purpose!==undefined && input.purpose!==purpose ||
      !Number.isFinite(threshold) || threshold<0 || threshold>1 || input.threshold!==undefined && input.threshold!==threshold)
    throw invalid('The method changed a required Case setting.');
  return {metric,repetitions,purpose,threshold};
}
