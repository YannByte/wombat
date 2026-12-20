// Copyright 2026 Google LLC
// Licensed under the Apache License, Version 2.0.
// Adapted from google-research/harness2@6868817518876de8fd170c6a8354daca273b6191
// harness2/core/context.py for Wombat's versioned assets and structured replies.

export const evidence = `# YOUR EVIDENCE

It is on disk, under evidence/. Read it -- do not answer from this message alone.

Open the task and current indexes first. Follow each evidence[].observation reference to the authorized observations. Follow content.file relative to evidence/. Read lessons from their index when provided. Inspect steps, failures, documents and diff line ranges before opening relevant trace entries. Trace indexes use zero-based positions. A file reference holds the entire original value, encoded as indicated. Follow shared files once but retain the source of every observation. Open history.index for the original harness, baseline, controls, committed batches and current checkpoint. Use trace for the starting execution. Follow each proposal index for its content, decision notes and samples. Follow the trace and assessment references to inspect the authorized source materials, actual deliverables and observations. Treat missing evidence as unknown. A renderer truncation marker is not a solver failure.

Inventory every available rollout or candidate and inspect each at least once before deciding. For a candidate, compare what changed from its editing baseline, what behavior changed in its rollout, what improved, and what regressed or remained unresolved. Then deep-read the evidence relevant to any edit. Cite the specific trajectory moment behind every change; one you cannot trace to a moment is speculation.

Treat supplied lessons and components as examples. Recheck their applicability and dependencies against this workspace. They are not installed merely because you can read them.`;
