# CLI instructions

Follow [root instructions](../../AGENTS.md) and [Agent operations](../../docs/decisions/proposed/architecture/2026-12-13-host-operations.en.md).

- Own arguments, help, progress, bounded input, output and exits. Follow the [CLI contract](README.md). Keep schema discovery local and read-only. Use stderr for progress.
- Keep registration and evidence handoff in composition. Task commands and structured calls use the same operations. Obtain verification from the owning service. Never trust a caller-supplied decision or grant additional scope on resume.
- Preserve unknown, partial and cancelled outcomes. Rebuild before testing installed paths and assembled entries.
