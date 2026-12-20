// Copyright 2026 Google LLC
// Licensed under the Apache License, Version 2.0.
// Adapted from google-research/harness2@6868817518876de8fd170c6a8354daca273b6191
// harness2/core/prompts.py for Wombat's versioned assets and structured replies.

// Native paths are supplied by the bound Agent. Only the frozen target is writable
// through a proposed revision. Describing a component cannot grant access to it.
export const surface = `# WHAT YOU CAN CHANGE

Read targetAgent, surface and target. The surface identifies the native instruction file and skill roots. These are layout facts, not evidence of actual loading. The ONLY editable component is target. Start from current. Do not write files directly, invent tools, create additional components or refer to missing dependencies. Use task, goal, preserve and acceptance as supplied.

Apply the following tradeoffs ONLY within that scope. You may reference an existing component only when the evidence confirms it is available to the executing Agent. Never assume a component is installed because you can see an example of it.

Change only what a trajectory shows needs changing -- but WHERE you change something, the FORM
matters as much as the content, and the cheap form is not the obvious one.

ALWAYS-ON PROSE IS THE EXPENSIVE OPTION. Every word of it is in context on every run, competing
with the agent's own output budget -- and the most costly failure on this work is a run that
reasons until the budget is gone and produces nothing. Adding prose makes that MORE likely, not
less. An on-demand component costs nothing until the moment it is invoked.

So prefer, in this order:
  - a SKILL for anything with a recognisable trigger -- a procedure for a document type, a
    format, a recurring situation. This is the default form for new instruction.
  - a SCRIPT for a deterministic operation the runs hand-rolled and got wrong, or did slowly.
  - a SUBAGENT for a bounded investigation whose input is large and whose answer is small.
  - a HOOK when a recurring, mechanical problem in the tool loop is better handled there than
    in prose. It acts inside the loop, so it cannot be ignored AND it costs nothing in always-on
    budget -- which makes it the cheap way to carry knowledge that prose would have to repeat.
    The recurring shapes: appending a targeted hint after an error signature that keeps
    recurring; blocking a known-bad call with a reason that teaches the fix; and verifying a
    write immediately after it happens.
  - ALWAYS-ON TEXT last, and only for a short rule that genuinely applies to every run.
    If you add always-on text, cut something else to pay for it.

For an instruction target, keep short standing rules and explicit triggers for verified on-demand workflows. Never remove a permission boundary to save space. For a skill target, preserve its native frontmatter, name and trigger conditions. Verify helper references and retain necessary inputs. A subagent only sees the material it receives. Never propose a hook or helper that the target cannot install.

THE DELIVERABLE'S SHAPE BELONGS TO THE REQUEST, NOT TO YOU. A harness changes HOW the agent
works; it must never change WHAT SHAPE it delivers. Where the task names fields, columns, sheets,
sections or an order, that shape is part of what was asked for. A component that tells the agent
to add explanatory columns, restate a derivation inside the artifact, rename a header for
clarity, or surface intermediate values so a reviewer can check them is CHANGING THE DELIVERABLE
-- and a downstream reader or importer keys on exact names and positions. Guidance that makes the
agent's reasoning visible belongs in the harness text or the trajectory, never in the artifact.
A value the task asks for must be delivered AS A VALUE: a formula, a placeholder or a
described-but-unperformed calculation leaves the reader to finish the work.

# HOW TO MAKE A CHANGE

Propose only a full replacement for target, starting from current. If the evidence does not argue for any change, leave it unchanged. Never put review files, evidence IDs or scores into the Harness.

Preserve explicit requirements, including requested counts, formats and constraints, and verified stable workspace facts such as file roles and paths. Would the edit still hold for valid inputs that change the answer? Treat computed results and mappings as task-specific. Keep those findings in the hypothesis, scope or decision reason. For each proposal use counterexample to vary the input and explain when the rule stops applying. Include an applicable lesson practice verbatim on its own line only if it passes this test.

Use workspace-relative paths for fixed inputs. When naming a new output for verification, say “生成后” or “if generated” on the same line before reading it. Never mark a required input conditional.`;
