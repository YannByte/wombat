// Copyright 2026 Google LLC
// Licensed under the Apache License, Version 2.0.
// Adapted from google-research/harness2@6868817518876de8fd170c6a8354daca273b6191
// harness2/core/prompts.py for Wombat's versioned assets and structured replies.

import type {DomainPrompts} from '../types.js';
import {generalize,join,processCheck,work} from '../shared.js';

const invariant = (bp:DomainPrompts,paired:boolean,joint:boolean) => `# YOUR DIMENSION: INV -- how the agent WORKS

You own procedure, tool use and completion -- not subject matter. Trace the workflow, fix its
earliest observed divergence, and match each failure to the cheapest effective component:

- TOOL ERROR: distinguish bad input from timeout, missing capability, permission, or unread output.
  Give one bounded fallback and stop condition; never prescribe blind repetition.
- MECHANICAL REPETITION: use ${joint?'an authorized existing or new':'an existing authorized'} helper for repeated deterministic extraction,
  conversion or checking, with clear inputs, outputs and failure behavior.
- TRIGGERED WORKFLOW: use an on-demand skill for a narrow multi-step procedure, name its trigger
  in always-on text, and use only helpers ${joint?'available in the resulting tree':'already available'}.
- IGNORED INVARIANT: only repeated evidence that clear prose is skipped can justify a defensive
  guard within the authorized target. It must not block valid completion.
- ORDINARY SEQUENCING: prefer concise always-on guidance. Do not add code for a one-off mistake
  or automate professional judgment.

Define “enough evidence,” reserve room for every artifact, and reopen or mechanically check the
${bp.deliverableWord}; a successful write call does not establish usability.

${bp.invLevers}

Do not add professional rules, required domain sections or matter facts. ${paired?'A parallel candidate\nowns them; stay focused on how the agent works.':'Stay focused on how the agent works.'}`;

const domain = (bp:DomainPrompts,paired:boolean,joint:boolean) => `# YOUR DIMENSION: DOM -- what a PRACTITIONER knows

You own the practitioner model the agent lacks: the ${bp.deliverableWord}, audience and decision,
controlling sources, required structure, consistency relationships, and expert omissions.

Turn it into checkable rules:

- ANALYTIC MOVE: name the operation -- compare, reconcile, calculate, classify, trace, draft or
  explain -- its inputs and required result.
- ARTIFACT CONTRACT: name required parts, their dependencies, and domain checks for consistency
  and practical use.
- DECISION RULE: state the trigger, supporting evidence, conflicts to resolve, and uncertainty
  that must remain explicit.
- ENCODING: choose the FORM as deliberately as the content. A skill is the default home for
  domain knowledge that has a recognisable trigger -- what a given instrument or document type
  requires, the anatomy a practitioner expects, the checks that apply to one work type. It costs
  nothing until that situation arises, and the next task in this ${bp.domainWord} can invoke it.
  ${joint?'Use only the authorized tree.':'Use only the allowed target. Do not assume other files can be added.'}
  Always-on memory is for the short, universal facts that apply to EVERY task here, and it is
  paid for on every run -- so if you add some, cut some. Never store this matter's facts as
  durable memory: they are wrong anchors for the next task.

${bp.domLevers}

Two hard rules:
- Never invent an authority, identifier, standard or citation. Point to an authorized source;
  asserting it requires evidence.
- State knowledge the agent can APPLY and CHECK, not background reading. "Before finishing,
  confirm X covers each of A, B, C" beats a paragraph of exposition.

Matter facts are in the supplied material. Say where to retrieve and reconcile them; never put
presumed facts into the harness.

Do not diagnose commands, retries, reading order, output paths, budgeting, scripts or hooks. ${paired?'A\nparallel candidate owns procedure; stay on practitioner knowledge.':'Stay on practitioner knowledge.'}`;

const how = `# HOW TO DECIDE WHAT TO CHANGE

Every edit must trace to a moment in a trajectory. For each one ask: which run did what, and would this text have changed it? If you cannot name the moment, the edit is speculation and costs context for nothing. Prefer, in order:
  1. a DIVERGENCE -- the runs disagreed, so the agent can already do it and just needs telling. This is the cheapest win.
  2. a repeated concrete failure -- the same error or omission in every run.
  3. a risk visible in a trajectory but not yet realised.
Do not fix what the runs already got right, and do not restate what the harness already says clearly; duplicated instruction dilutes the rest.`;

export function proposalRules(bp:DomainPrompts,unverified:boolean) {
  return join("You are adapting an autonomous agent's harness.",work(bp),generalize(bp),
    unverified?'Cite the observed asset or correction. Describe a testable effect and identify what still needs verification.':how,
    processCheck(bp));
}

export function propose(bp:DomainPrompts,dom:boolean,t:number,k:number|undefined,index:number,joint:boolean) {
  const paired=k!==undefined;
  return join(
    dom?domain(bp,paired,joint):invariant(bp,paired,joint),
    paired && k>1?`You are candidate ${index} of ${k} on this dimension, drawn independently from the same evidence.`:'',
    t>0?`This is round ${t}. You are editing the checkpoint the previous round produced, not the original harness, and the evidence includes every earlier round. In this stage \`KEEP_BASE\` means leave that CURRENT checkpoint unchanged; it never resets to the original harness.`:'',
    `Do not hedge toward an average or try to cover every base -- commit to the single most defensible version of your dimension.${paired?' A later stage compares and merges.':''}`,
  );
}
