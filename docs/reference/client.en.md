# Client behavior

[中文](client.md) | English

The client exports the generated Harness request, result and validation contracts. The Node entry checks workspaces, stores candidate revisions and receipts, and coordinates apply and undo. Review change state before retrying a write interrupted by process exit.

The Node entry also inspects plugin discovery and resource compatibility for installation checks. See the [architecture](../development/architecture.en.md) for module responsibilities.
