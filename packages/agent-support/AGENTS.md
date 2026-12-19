# Agent support library instructions

Follow [package boundaries](../../docs/decisions/proposed/architecture/2026-12-19-plugin-packages.en.md) and [native static checks](../../docs/decisions/proposed/architecture/2026-12-19-agent-static-checks.en.md).

- Provide only product-agnostic utilities: safe JSON, TOML and YAML parsing, byte counts, executable hashing, process tree cleanup, local access diagnostics and explicit task source reading.
- Never import Cordis, register plugins, list concrete Agent plugins or manage lifetimes.
- Never select product defaults, interpret native Agent fields or emulate product precedence with switches.
