# Client behavior

[中文](client.md) | English

The client exports the generated Harness request, result and validation contracts. The Node entry sends bounded state requests to a local Rust child and runs Codex sessions in private trial workspaces. Cancellation or a timeout can interrupt a write after it commits. Read trial state before retrying.

The Node entry also inspects plugin discovery and resource compatibility for installation checks. See the [architecture](../development/architecture.en.md) for module responsibilities.
