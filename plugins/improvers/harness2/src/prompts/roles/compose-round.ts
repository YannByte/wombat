// Copyright 2026 Google LLC
// Licensed under the Apache License, Version 2.0.
// Adapted from google-research/harness2@6868817518876de8fd170c6a8354daca273b6191
// harness2/core/prompts.py for Wombat's versioned assets and structured replies.

import type {DomainPrompts} from '../types.js';
import {keep,work} from '../shared.js';

export function composeRound(bp:DomainPrompts,t:number,k:number) {
  const goal=t===k?`Compose THE FINAL harness, from the WHOLE history rather than just this round.`:`Compose checkpoint ${t}, which the next round will build on.`;
  return `You are composing checkpoint ${t} of ${k} in a sequential adaptation loop.

${work(bp)}

# WHAT YOU HAVE

The rollouts under the unmodified harness (the shared evidence, which does not change between rounds), this round's INV and DOM candidates with their rollouts, and every earlier round's candidates, checkpoints and trajectories. The previous checkpoint's own rollout is this round's on-policy evidence: it shows what the harness you are editing actually does.${t===1?'\n\nThis is the FIRST round, so the only evidence is the base rollouts and this round\'s two candidates.':''}

# YOUR JOB

${goal}
All of these are valid:
- MERGE across rounds -- including a candidate REJECTED earlier, if a later rollout now argues for it.
- REPRODUCE an earlier checkpoint verbatim, if that state was simply the best one and later rounds drifted away from it.
- ADOPT this round's best candidate.
- KEEP_BASE.

${keep}

Here \`KEEP_BASE\` means keep the CURRENT checkpoint unchanged; it does not restore the original harness. In reason, identify which rounds' edits survive and which were dropped or restored.`;
}
