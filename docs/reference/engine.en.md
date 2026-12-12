# Harness engine reference

[中文](engine.md) | English

The engine coordinates workspace checks, candidate review and writes, and Skill evaluations. It stores check evidence, exact candidate revisions, receipts and Skill evaluation reports in the local Wombat data directory. Review the change state before retrying a write after a process exit.

Host adapters provide static facts and native observations. For the available evaluation coverage by host, see [Skill candidate verification](../guides/cli.en.md). See the [generated contracts](../development/contracts.en.md) for public fields and validation.
