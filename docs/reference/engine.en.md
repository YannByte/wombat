# Harness engine reference

[中文](engine.md) | English

The engine coordinates workspace checks, candidate review and writes, Skill evaluations, task comparisons, and lesson reuse. It stores check evidence, exact candidate revisions, receipts and Skill evaluation reports in the local Wombat data directory. Review the change state before retrying a write after a process exit.

Wombat stores lessons per workspace and records proposal and confirmation separately. It identifies components by line. Reuse requires a single added or replaced line with an isolated effect. Before evaluation, the engine reads the original revision again and checks dependencies and artifact fingerprints. Undo, suspension, or invalid evidence prevents subsequent reuse.

Host adapters provide static facts and native observations. For the available evaluation coverage by host, see [Skill candidate verification](../guides/cli.en.md). See the [generated contracts](../development/contracts.en.md) for public fields and validation.
