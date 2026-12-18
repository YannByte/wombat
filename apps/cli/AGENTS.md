# CLI instructions

Follow the [CLI contract](README.md) and [operation boundaries](../../docs/decisions/proposed/architecture/2026-12-13-host-operations.en.md).

- Own arguments, help, I/O limits and exits. Follow the [copy rules](../../docs/i18n/product.en.md). Send progress to stderr. Keep command help local and read-only.
- Route named commands through typed operations. Keep registration and evidence handoff in composition. Obtain verification from the owner. Never trust caller decisions or expand scope on resume.
- Preserve unknown, partial and cancelled outcomes. Rebuild before testing installed paths or assembled entries.
