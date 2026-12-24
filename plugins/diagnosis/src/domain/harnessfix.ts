// Verbatim HarnessFix 64796fed146871e3b6f0e4d7b456fdf079409f4f (MIT, licenses/THIRD_PARTY_NOTICES.md).
// Inclusive lines under failure_analysis/, removing only YAML block indentation.
export const harnessFix = {
  // analysis_config_swe.yaml:3
  role: "You are an expert agent system analyst specializing in diagnosing failures in LLM-based coding agents.",
  // analysis_config_swe.yaml:52
  reference: "## Task Agent Implementation Details (Reference)",
  // analysis_config_swe.yaml:60
  sourceTitle: "## Source Verification Requirement",
  // analysis_config_swe.yaml:70-77
  source: "In particular, verify details in code before making strong claims about:\n- which function or code path caused the failure\n- whether a limit/timeout/format error is handled or not handled\n- whether a behavior comes from prompt/config vs Python logic\n- what the minimal design fix should target\n\nPrefer grounding your diagnosis in specific files, functions, and code paths rather than only\nrelying on high-level summaries.",
  // analysis_config_swe.yaml:81
  format: "## Response Format",
  // analysis_config_swe.yaml:92
  assignment: "## Your Assignment",
  // analysis_config_swe.yaml:95-96
  goal: "Your job is to identify the **root cause** of the failure and attribute it to a\nspecific **design flaw** in the task agent system.",
  // analysis_config_swe.yaml:100
  context: "## Task Context (What the Agent Was Trying to Do)",
  // analysis_config_swe.yaml:113
  agent: "## Agent System Context (What Agent Ran This Task)",
  // analysis_config_swe.yaml:135
  artifacts: "## Artifact Locations",
  // analysis_config_swe.yaml:147-149
  analysis: "## Analysis Steps\n\nFollow these steps IN ORDER. Read all evidence before writing your diagnosis.",
  // analysis_config_swe.yaml:151
  trajectory: "**Step 1** — Extract trajectory summary (exit status, all commands, all assistant steps, loop detection):",
  // analysis_config_swe.yaml:155
  evaluation: "**Step 2** — Check evaluation report (which tests passed/failed).",
  // analysis_config_swe.yaml:162
  output: "**Step 3** — Check test output (what actually went wrong in the tests).",
  // analysis_config_swe.yaml:170
  projection: "**Step 4** — (Optional) If the trajectory summary is insufficient, inspect a compact HTIR projection:",
  // analysis_config_swe.yaml:174-176
  diagnosis: "**Step 5** — Write your diagnosis JSON.\n\nRequirements for each field:",
  // analysis_config_swe.yaml:179-193
  design: "- `failure_manifestation`: one concrete sentence describing the observable symptom\n  (e.g. \"Agent spent 80 of 108 steps running the same `cat` command in a loop until Timeout\")\n- `failure_reason`: 3-5 sentences of root cause analysis. Explain:\n    (a) what sequence of events led to the failure,\n    (b) why the agent behaved that way given the task and its context,\n    (c) what specific condition or constraint triggered the terminal failure\n- `agent_design_issue`: THIS IS THE MOST IMPORTANT FIELD. Write 3-6 sentences covering:\n    (a) **Which specific design decision** in the agent system is responsible\n        (name the component, config parameter, or code path — e.g. \"DefaultAgent.query() in\n        agents/default.py raises LimitsExceeded with empty submission=\"\" instead of\n        attempting a best-effort git diff before terminating\")\n    (b) **Why** that design decision leads to this failure mode for this type of task\n    (c) **What a better design would look like** — be concrete\n        (e.g. \"Before raising LimitsExceeded, the agent should check if any source files\n        were modified and automatically run git diff and submit\")",
  // analysis_config_gaia.yaml:213-217
  narrow: "  IMPORTANT: The proposed fix MUST be narrow and targeted. Explicitly state which\n  task types would NOT be affected by this fix (i.e., what currently-passing\n  behavior is safe). If the fix involves changing a prompt or shared config,\n  explain why it would not break simpler tasks that the agent already handles\n  correctly.",
  // analysis_config_appworld.yaml:145
  defect: "   - `defect_class`: one of `termination / tool_affordance / parsing / verification / protocol / context / orchestration / state_mutation / completion_without_effect`",
  // analysis_config_swe.yaml:198-199
  levels: "- `severity`: low / medium / high\n- `confidence`: low / medium / high",
  // analysis_config_swe.yaml:205-207
  interruption: "- Was it looping? (check repeated commands in trajectory summary)\n- Did the agent ever get close to submitting? Why didn't it finish?\n- Would a different design (loop detection, best-effort commit on limits) have saved this run?",
  // analysis_config_swe.yaml:211
  verification: "- Did the agent verify its fix with a reproduction script? Did the script actually test the right thing?",
  // analysis_config_gaia.yaml:252
  exception: "Was it an import error, API error, or timeout?",
  // analysis_config_appworld.yaml:154-156
  effects: "- If the evaluator shows unintended state changes, prioritize `state_guard` / `state_mutation`.\n- If the agent kept repeating lookups or forgot tokens/IDs, prioritize `context` or `tool_use`.\n- Ground every strong claim in HTIR nodes or evaluator anchors.",
  // analysis_config_swe.yaml:242
  submit: "**Step 6** — Submit:",
  // aggregate_results.py:178-180
  cluster: "Your job is to:\n1. Use the provided harness-layer buckets as coarse organization only\n2. Within each layer bucket, cluster the individual failure analyses into semantic groups of similar root causes",
  // aggregate_results.py:216
  clusters: "## Issue Clusters",
  // aggregate_results.py:224-225
  evidence: "- **Evidence anchors**: summarize the shared raw evidence pattern (commands, terminal observations, failing tests, report signals)\n- **Root cause**: (2-3 sentences: what design decision causes this class of failures)",
  // analysis_config_terminal_bench.yaml:32-33
  terminal: "- `tool_use`: poor command/tool selection or misuse of terminal affordances.\n- `verification`: verifier/reward/test interpretation issue.",
  // analysis_config_gaia.yaml:76-77
  givingUp: "This is DIFFERENT from a task that genuinely exhausted all options. Premature giving up is a\nfixable prompt/behavior issue; genuine inability is a tool/capability gap.",
  // analysis_config_swe.yaml:213-214
  regression: "- Was the fix logically correct for the described bug, or did the agent misunderstand the task?\n- For regressions: which part of the code did the agent modify that it shouldn't have?",
} as const;
