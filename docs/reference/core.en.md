# Core state

[中文](core.md) | English

The core stores trial state in `harness-v1` under the [local data directory](privacy.en.md). It binds the plan to file hashes and accepts application only for a recommended revision in the expected state. Undo checks the applied version before restoring the original. An interrupted apply or undo can reconcile against the original and candidate hashes.

The core accepts one bounded JSON operation on stdin and writes one result. The native interface serves the CLI and the [contract generator](../development/contracts.en.md).
