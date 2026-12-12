# Engine Instructions

Follow [root instructions](../AGENTS.md) and the [delivery workflow](../docs/development/workflow.en.md). Current behavior belongs in the [engine reference](../docs/reference/engine.en.md).

- Keep coordination in application services and current checks, change state and verification in their domains. Cross-domain requests go through application services and stable references.
- Depend on host ports in domains. Implement native protocols in hosts and share filesystem safeguards, locking, storage and process cleanup through infrastructure.
- Validate untrusted inputs at entry points. Preserve persisted versions, partial evidence, cancellation and conflict handling.
- Rebuild before testing package exports and the assembled CLI.
