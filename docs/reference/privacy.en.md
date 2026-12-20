# Privacy and local data

[中文](privacy.md) | English

Workspace checks read the selected files locally. Check records, proposed diffs, and original content for undo stay under the local Wombat data directory. `WOMBAT_DATA_HOME` overrides the platform default. Software installation and updates use separate software downloads.

On macOS, the sign-in check returns only a status. A separate native DSH process accesses the local account. The task calls the bound model through a private socket. For file-based ChatGPT sign-in, Wombat temporarily references the login file during startup of the signature-verified Codex process. It removes the reference before sending the task. An outer sandbox prevents the main process from writing to the login store. Only the system launcher `/usr/bin/sandbox-exec` can start without this outer restriction to apply the Codex task sandbox. Wombat does not read or copy login tokens.

Skill discovery checks run locally. Before submitting activation cases, confirm that the task prompts, candidate, and selected workspace files are suitable for the selected Agent's model service. The isolated session can read those copies. The saved local report contains file digests, outcomes, and event IDs. It excludes case prompts and raw tool output.

Frozen plans store the request and selected file fingerprints locally for recovery. Executors receive only the task prompt and the approved workspace copy. Reports can include selected artifacts, evidence excerpts, fingerprints, event IDs, and review results.

Before exploration, content review, blind comparison, or reflection, confirm that the selected model service can receive the material. Codex task trials archive input copies, deliverables, events, commands and tool output locally. Graders, proposers, composers and reflectors can inspect read-only copies for the selected trials as needed. The Agent can send the content it reads to the model service. Proposers and composers can receive the target file content and related evidence. Graders can receive artifact text and criteria. Comparators receive only the task, quality dimensions, and text with neutral labels. Check the text for identifying information first. Reflectors can receive a selected correction or trial judgments and feedback.

Reflections, feedback, lesson revisions, conditions, and evidence references stay in local storage. Proposal sessions can receive selected practices, counterexamples, and invalidation conditions. Static checks for Claude Code and DSH read local files without launching an Agent or sending material to a model.

Wombat uses the real project path to separate Case text, frozen copies, batch plans, sessions, and JSON reports under `workspaces/` in the data directory. Sessions can include user input, planned parameters, and diffs. Guided improvement sends the input and summaries of recent turns and actions to the selected Agent's model service. Case drafts also use approved evidence. Treat the directory as private. Inspect and redact each item before you share it.
