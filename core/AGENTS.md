# Rust Core Instructions

Follow [root instructions](../AGENTS.md) and the [architecture](../docs/development/architecture.en.md).

- Keep Cargo.lock fixed and build with --locked. Keep public DTOs explicit and generate their external contracts.
- Bind the trial to selected files, checks and actual execution evidence. Preserve independent input, storage and protocol versions.
- Verify paths, hashes and state before applying or undoing a write. Preserve unsupported data and subsequent user edits.
- Cover state changes and failures with focused tests. Run fmt and locked clippy under the [delivery workflow](../docs/development/workflow.en.md).
