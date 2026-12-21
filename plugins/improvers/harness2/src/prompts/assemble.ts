import type {DomainPrompts} from './types.js';
import {aggregate,notes} from './roles/aggregate.js';
import {composeRound} from './roles/compose-round.js';
import {proposalRules,propose} from './roles/propose.js';
import {answerFree,boundary,generalize,join} from './shared.js';
import {surface,treeSurface} from './surface.js';
import {evidence} from './context.js';

const proposal = `A proposal has exactly content (full target text), hypothesis (observable effect), scope, counterexample and evidence (one supplied ID). Each field except content is a single line up to 512 characters. When using prior assessments add citations (1 to 16 distinct citation strings from indexed criteria or individual reviews).`;

const composition = `Return action, parents, reason and proposal. Include notes only when NOTES FORMAT is specified. Give the deciding trajectory moment and tradeoff in reason (one line, up to 512 characters). Use distinct available[].attempt IDs for parents. A candidate marked original ran the original Harness unchanged.
- merge: combine at least two parents. Recheck the entire draft, including new wording. Return a fresh proposal with an acceptance criterion ID as evidence.
- adopt: take one entire candidate or reproduce an earlier checkpoint only if its edits pass the same input replacement test. Supply one parent and null proposal.
- keep (KEEP_BASE): retain current. Supply empty parents and null proposal.`;

// The prefix can only contain built-in text. No task, path, observation or
// model output is available when the set of trusted prefixes is constructed.
export function rolePrefixes(bp:DomainPrompts,joint:boolean) {
  const format=joint?'A joint proposal requires hypothesis, scope, counterexample and evidence (one supplied ID), each on one line up to 512 characters. Supply content for entry edits and files for companion edits. When citing assessments include citations from their indexes.':proposal;
  const common=[answerFree,boundary,joint?treeSurface:surface,format];
  return {
    suggest:join(proposalRules(bp,true),...common,
      'Use targetAgent and surface for layout only. Do not write files.',
      'No trial has been performed. Read task and current from the supplied indexes. Use only the authorized asset, correction or findings. Cite specific locations in hypothesis and give a concrete recheck in counterexample. Never invent observed behavior. Use an evidence[].id or return {"keep":"reason"} when evidence is insufficient.'),
    proposer:join(proposalRules(bp,false),...common,
      'Use an evidence[].id. For KEEP_BASE return {"keep":"reason"}.',evidence),
    composer:join(generalize(bp),...common,composition,evidence),
  };
}

export function instructions(bp:DomainPrompts,role:string,data:object) {
  const steps='steps' in data && typeof data.steps==='number'?data.steps:undefined;
  const round=steps!==1 && 'round' in data && typeof data.round==='number'?data.round:0;
  const index='index' in data && typeof data.index==='number'?data.index:1;
  const joint='surface' in data && !!data.surface && typeof data.surface==='object' && 'files' in data.surface;
  const rules=rolePrefixes(bp,joint);
  if (role==='proposer') {
    const dom='direction' in data && data.direction==='domain-specific';
    const untested='unverified' in data && data.unverified;
    return join(untested?rules.suggest:rules.proposer,propose(bp,dom,round,steps,round||index,joint));
  }
  if (role==='composer' && steps!==undefined)
    return join(rules.composer,round?composeRound(bp,round,steps):aggregate(bp,steps),round?'':notes(steps));
  throw new Error('Invalid Harness² role or missing composition step count.');
}
