# Application host instructions

Follow the [frontend boundary](../docs/decisions/implemented/architecture/2026-12-22-cli-plugin.en.md) and [operation boundaries](../docs/decisions/proposed/architecture/2026-12-13-host-operations.en.md).

- Select trusted built-ins by operation. Supply the [CLI](../plugins/interfaces/cli/README.md) with streams, cancellation and typed operations. Keep presentation in the frontend.
- Keep registration and evidence handoff in composition. Obtain verification from the owner. Never trust caller decisions or expand scope on resume.
- Preserve unknown, partial and cancelled outcomes. Dispose request scopes before setting the exit code. Rebuild before testing installed paths or assembled entries.
