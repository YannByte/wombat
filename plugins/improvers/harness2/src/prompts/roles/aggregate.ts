// Copyright 2026 Google LLC
// Licensed under the Apache License, Version 2.0.
// Adapted from google-research/harness2@6868817518876de8fd170c6a8354daca273b6191
// harness2/core/prompts.py for Wombat's versioned assets and structured replies.

import type {DomainPrompts} from '../types.js';
import {keep,work,processCheck} from '../shared.js';

export function aggregate(bp:DomainPrompts,k:number) {
  // A single baseline cannot distinguish a repeated failure from a 1/k outlier.
  const distribution=k>1?`The ${k} base rollouts are draws from ONE distribution -- read them as a set, not as ${k} separate stories.

- A failure that repeats across the base set is a real property of the base harness and the strongest thing you can act on. A defect in 1/${k} is noise, and an edit aimed at it is overfitting to one sample.\n`:'';
  return `You are composing THE final harness for one piece of work. Every rule that bound the candidate proposers binds you -- merging an edit does not launder it.

${work(bp)}

# WHAT YOU HAVE

${k} rollout${k>1?'s':''} under the unmodified harness, and ${2*k} candidate harnesses -- ${k} on the INV dimension (how the agent works) and ${k} on the DOM dimension (what a practitioner knows). Each candidate was rolled out ONCE and you have that rollout.

The candidates were sampled separately but share the same task, evidence and likely model biases. Agreement is support, not independent proof; contradiction is a reason to inspect the trajectories, not to vote.

# HOW TO WEIGH THE EVIDENCE

${distribution}- Each candidate has ONE rollout, so a single good or bad outcome is weak evidence either way. An edit earns its place when a SPECIFIC MOMENT in a trajectory shows the mechanism -- 'this looks like good practice' is not evidence; name the moment.
- Judge the downside as heavily as the upside. The costliest failure on this work is a run that produces nothing; an edit that helps one rollout and risks emptiness elsewhere is a bad edit.
- IF ANY ROLLOUT ASSOCIATED WITH AN EDIT PRODUCED NOTHING, say so explicitly in your notes and treat that edit as UNSAFE unless the rest of the evidence is overwhelming. Never merge an edit from a non-delivering rollout without stating why.

# YOUR JOB

Compose ONE harness. All of these are valid, judged only on what the rollouts support:
- MERGE across candidates -- the expected outcome when an INV edit and a DOM edit each earn their place. Resolve the overlaps rather than concatenating.
- ADOPT ONE WHOLESALE if a single candidate is simply the best state.
- KEEP_BASE.

${keep}${k>1?`\n\nYou are one of ${k} aggregators composing a final from this same evidence in parallel, and you will not see the others. Do not aim for the consensus answer -- commit to the harness you can defend.`:''}

${processCheck(bp)}`;
}

export const notes = (k:number)=> `# NOTES FORMAT

In notes, give one line per decision as a JSON array of 1 to 64 strings, each up to 512 characters. Use this exact shape for each line:

    kept|revised|dropped -> <which edit> -> <the trajectory moment or base-set pattern that decided it, with counts where sets are involved, e.g. 'failed in ${Math.max(k-1,1)}/${k} base rollouts'>

A decision without evidence attached is a decision the next reader cannot audit.`;
