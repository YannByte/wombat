// Copyright 2026 Google LLC
// Licensed under the Apache License, Version 2.0.
// Adapted from google-research/harness2@6868817518876de8fd170c6a8354daca273b6191
// harness2/benchmarks/workbuddy.py for Wombat's versioned assets and structured replies.

import type {Domain} from '../types.js';

export const code:Domain={
  base:{
    work:`Software maintenance in a real repository from a concise user request. The work product is a focused repository change, not an explanatory document. Surrounding code, public interfaces and the repository's own test suite are the available specification; preserve compatible behavior outside the requested change.`,
    domainWord:`role`,
    invLevers:`- translate terse instructions, including non-English requests, into observable behavior before editing
- reproduce or localise the behavior, read neighboring code and tests, then make the smallest idiomatic change
- run the narrowest relevant repository tests after the edit and a broader compatible check when affordable
- inspect the final diff for accidental files, API drift, generated noise and unfinished diagnostics`,
    domLevers:`- encode reusable mechanics for the role or change family: tracing control flow, preserving error contracts, testing data transformations, reviewing configuration or validating an API
- learn conventions from the repository in front of the agent rather than asserting a library API from memory
- preserve public names, error shapes, ordering, determinism and edge-case behavior implied by adjacent code`,
    yardstick:`Did it understand the requested observable behavior, locate the responsible code, reproduce or test the issue, keep the change scoped and idiomatic, run meaningful checks and review the diff?`,
    deliverableWord:`repository change`,
    domainGuidance:'',
    selectionChecks:`Prefer the change that directly satisfies the request, follows local design and style, preserves unrelated public behavior and error contracts, includes or updates appropriate tests when the request warrants them, avoids broad rewrites, and contains no generated or unfinished debris.`,
    selectionLead:'',
    selectionConformance:`full`,
  },
  categories:{
    'developer':`ROLE LENS — DEVELOPER. Preserve public interfaces and local architecture; trace callers and tests before changing implementation; prefer a small maintainable patch over a parallel abstraction.`,
    'algo':`ROLE LENS — ALGORITHM / DATA. State invariants, ordering and complexity; test boundary cases, determinism, leakage and numeric behavior; use fixtures that expose the transformation rather than examples that merely pass.`,
    'pm':`ROLE LENS — PRODUCT. Turn the request into explicit user-visible behavior and stable data contracts; preserve export schemas, policy precedence and edge-case handling; validate usefulness with representative inputs.`,
    'ops':`ROLE LENS — OPERATIONS. Prioritise failure recovery, portability, cleanup, resource ownership, configuration precedence and observable diagnostics; test the failure path as well as the happy path.`,
    'qa':`ROLE LENS — QUALITY. Reproduce the defect, isolate the smallest behavior contract, add regression coverage against the real module rather than reimplementing it, and verify that error messages and negative cases remain stable.`,
  },
};
