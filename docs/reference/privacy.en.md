# Privacy and local data

[中文](privacy.md) | English

Workspace checks read the selected files locally. Check records, proposed diffs, and original content for undo stay under the local Wombat data directory. `WOMBAT_DATA_HOME` overrides the platform default. Software installation and updates use separate software downloads.

Skill discovery checks run locally. Before submitting activation cases, confirm that the task prompts, candidate, and selected workspace files are suitable for the selected host's model service. The isolated session can read those copies. The saved local report contains file digests, outcomes, and event IDs. It excludes case prompts and raw tool output.
