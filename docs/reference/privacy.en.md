# Local data and model calls

[中文](privacy.md) | English

Workspace checks read the selected files locally. Check records, proposed diffs, and original content for undo stay under the local Wombat data directory. `WOMBAT_DATA_HOME` overrides the platform default. Software installation and updates use separate software downloads.

On macOS, the sign-in check returns only a status. A separate native DSH process accesses the local account. The task calls the bound model through a private socket. For file-based ChatGPT sign-in, Wombat temporarily references the login file during startup of the signature-verified Codex process. It removes the reference before sending the task. An outer sandbox prevents the main process from writing to the login store. Only the system launcher `/usr/bin/sandbox-exec` can start without this outer restriction to apply the Codex task sandbox. Wombat does not read or copy login tokens.

Diagnosis, evaluation and improvement use the selected project, sources, tasks and model. Wombat uses the original text. Requests to the selected model can include command arguments, working directories, tool output and file contents. Static checks, previews and saved reports do not start a model.

After reading task history, diagnosis stores a local snapshot of related project instructions, Skills, hooks, workflow scripts and guides. It stores up to 96 files and 1 MiB of text in total. Each inquiry indexes up to 20 files and can provide sections to the selected model on demand. Reports can retain paths, versions, line numbers and short quotes.

Frozen plans store the request and selected file fingerprints locally for recovery. Executors receive only the task prompt and the approved workspace copy. Reports can include selected artifacts, evidence excerpts, fingerprints, event IDs, and review results.

Codex archives trial inputs, outputs, events, commands and tool output locally. Diagnosis reads evidence by step. Proposal, review and reflection roles use the relevant records. Blind comparisons use neutral labels for the two versions. Skill evaluations store the original prompts and digests for reuse.

Reflections, feedback, lesson revisions, conditions, and evidence references stay in local storage. Proposal sessions can receive selected practices, counterexamples, and invalidation conditions. Static checks for Claude Code and DSH read local files without launching an Agent or sending material to a model.

Wombat stores Cases, snapshots, plans, sessions and reports under `workspaces/` by real project path. Case export writes the selected revision to a new file. Reports can include original commands, instruction text, requests and evidence references.
