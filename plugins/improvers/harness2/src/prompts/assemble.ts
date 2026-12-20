import type {DomainPrompts} from './types.js';
import {aggregate,notes} from './roles/aggregate.js';
import {composeRound} from './roles/compose-round.js';
import {propose} from './roles/propose.js';
import {answerFree,boundary,generalize,join} from './shared.js';
import {surface,treeSurface} from './surface.js';
import {evidence} from './context.js';

const proposal = `A proposal has exactly content (full target text), hypothesis (observable effect), scope, counterexample and evidence (one supplied ID). Each field except content is a single line up to 512 characters. When using prior assessments add citations (1 to 16 distinct citation strings from indexed criteria or individual reviews).`;

const composition = `Return action, parents, reason and proposal. Include notes only when NOTES FORMAT is specified. Give the deciding trajectory moment and tradeoff in reason (one line, up to 512 characters). Use distinct available[].attempt IDs for parents. A candidate marked original ran the original Harness unchanged.
- merge: combine at least two parents. Recheck the entire draft, including new wording. Return a fresh proposal with an acceptance criterion ID as evidence.
- adopt: take one entire candidate or reproduce an earlier checkpoint only if its edits pass the same input replacement test. Supply one parent and null proposal.
- keep (KEEP_BASE): retain current. Supply empty parents and null proposal.`;

export function instructions(bp:DomainPrompts,role:string,data:object) {
  const steps='steps' in data && typeof data.steps==='number'?data.steps:undefined;
  const round=steps!==1 && 'round' in data && typeof data.round==='number'?data.round:0;
  const index='index' in data && typeof data.index==='number'?data.index:1;
  const joint='surface' in data && !!data.surface && typeof data.surface==='object' && 'files' in data.surface;
  const format=joint?'A joint proposal requires hypothesis, scope, counterexample and evidence (one supplied ID), each on one line up to 512 characters. Supply content for entry edits and files for companion edits. When citing assessments include citations from their indexes.':proposal;
  const common=[answerFree,boundary,joint?treeSurface:surface,format];
  if (role==='proposer') {
    const dom='direction' in data && data.direction==='domain-specific';
    const untested='unverified' in data && data.unverified;
    if (untested) return join(propose(bp,dom,round,steps,index,true,joint),...common,
      'Use targetAgent and surface for layout only. Do not write files.',
      'No trial has been performed. Read task and current from the supplied indexes. Use only the authorized asset, correction or findings. Cite specific locations in hypothesis and give a concrete recheck in counterexample. Never invent observed behavior. Use an evidence[].id or return {"keep":"reason"} when evidence is insufficient.');
    return join(propose(bp,dom,round,steps,round||index,false,joint),...common,
      'Use an evidence[].id. For KEEP_BASE return {"keep":"reason"}.',evidence);
  }
  if (role==='composer' && steps!==undefined) {
    return join(round?composeRound(bp,round,steps):aggregate(bp,steps),
      generalize(bp),...common,composition,round?'':notes(steps),evidence);
  }
  throw new Error('Invalid Harness² role or missing composition step count.');
}
