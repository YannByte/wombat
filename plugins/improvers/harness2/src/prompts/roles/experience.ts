// Copyright 2026 Google LLC
// Licensed under the Apache License, Version 2.0.
// Adapted from google-research/harness2@6868817518876de8fd170c6a8354daca273b6191
// harness2/core/prompts.py for Wombat's versioned assets and structured replies.

import type {DomainPrompts} from '../types.js';
import {answerFree,boundary,join,work} from '../shared.js';
import type {Reflector} from '@wombat/improvement';

const introduction=`You are reading the authorized record of one improvement round: a base harness, the edits proposed against it, the executions those edited harnesses produced, and any final selection. Identify what each edit did and what future work in this area can learn from it.`;

const experience = `# THE ADOPTED CANDIDATE IS NOT THE ONLY EVIDENCE

When selection compared DELIVERABLES with the harnesses hidden, the choice says which output read best -- not which edit worked. Treat every candidate as evidence. An edit that appeared only in a rejected candidate may still be the one that changed behavior for the better, and an edit inside the adopted candidate may have contributed nothing to why it was adopted. Read the trajectories, not the verdict.

# WHAT EACH EDIT DID

Diff every supplied candidate harness against its recorded before text. For each component any candidate changed, identify the component, what the edit actually changed, the observed difference in execution it produced, and a verdict.

Verdicts are \`helped\`, \`hurt\`, \`no observed effect\` and \`confounded\`. Use \`confounded\` -- and prefer it -- whenever a candidate changed several components at once and no execution isolates one of them, or when a single rollout is all that stands behind the difference. A confounded row is a useful record; an invented attribution poisons the library for every later task. Cite the run and the point in the trajectory where behavior diverges. If two candidates changed the same component in different ways, say which forms were tried and what each produced.`;

const transferable = `# THE ONE LESSON THAT TRANSFERS

Now write at most one durable entry, and only if the evidence supports it.

The \`cue\` describes the SHAPE OF SITUATION the lesson applies to, so it can fire on a different matter. Not this task's facts -- the pattern. The \`practice\` is the operation to perform on a harness, stated so it can be applied and checked, and it must name the component it concerns.

Too generic is useless ('be thorough'); too specific never fires again ('the fee rose to 250 on Jan 1'). Aim between: 'when an instrument performs several sequential acts and one of them terminates the actor's own authority, order them so the terminating act comes last'.`;

const trialLimit=`A lesson resting only on \`confounded\` rows is a guess: narrow it to what the record does show, or decline. Adoption alone never establishes that an edit helped or will transfer. If the record shows no concrete, reusable execution contrast, return noEntry.`;

const analysis=`Open edits and the indexed assessments, traces and saved outputs for the baseline, trial and supplied alternatives. Probe evidence alone cannot establish a quality gain. For a retained original without an edit return noEntry. Never attribute a group result to one edit.`;

const joint = `The trial did not isolate the edits. Return only noEntry (reason) and edits (one item per primary change component in the edits index in order). Each item must contain exactly line (copy the line number), evidence (one supplied criterion ID), delta (observable behavior or delivery difference with a precise location, or explicitly unknown), and limitation (what prevents attribution). All text must be single-line, up to 512 characters per field. Do not propose a lesson.`;

const lesson = `Return exactly cue (when this applies), practice (one reusable action), observation (verified change with a precise source location), evidence (one supplied ID), hypothesis (possible mechanism), nextTest (a discriminating check) and limitation (confounders or counterexample). Each value is a single line up to 512 characters. Keep case facts out of the practice. Do not claim causality, confirmation or approval. If evidence is weak, contradictory or specific to this task return only {"noEntry":"reason"}.`;

const correction='For a correction alone report the requested convention without inferring a trial result.';

export function experiencePrompt(bp:DomainPrompts) {
  const format=(body:string,output:string)=>join(body,answerFree,boundary,'# OUTPUT FORMAT',output);
  const trial=join(introduction,work(bp),experience,analysis);
  const prompts={
    trial:format(join(trial,transferable,trialLimit),lesson),
    joint:format(trial,joint),
    correction:format(join(correction,transferable),lesson),
  };
  const reflection:Reflector=input=>{
    if (input.attribution?.isolated===false || (input.exploration?.attempts[0]?.components.length??0)>1)
      return prompts.joint;
    return input.trace || input.exploration || input.edits || input.assessments?.length
      ? prompts.trial : prompts.correction;
  };
  return {prompts,reflection};
}
