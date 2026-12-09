# Privacy and local data

[中文](privacy.md) | English

Wombat uses selected task materials and workspace instructions. During a trial the local Codex host sends these materials to the model service through the existing sign-in. Global instructions participate only when selected for the trial. Command networking, web access, MCP and Hooks are disabled in the trial.

Workspace checks read the selected files locally. Check records, proposed diffs, trial reports, and original content for undo stay under the local Wombat data directory. `WOMBAT_DATA_HOME` overrides the platform default. Software installation and updates use separate software downloads.
