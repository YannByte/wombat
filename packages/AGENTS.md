# Base package instructions

Follow [package ownership](../docs/decisions/implemented/architecture/2026-12-22-package-ownership.en.md).

## Host

Follow the [frontend boundary](../docs/decisions/implemented/architecture/2026-12-22-cli-plugin.en.md) and [operation boundaries](../docs/decisions/proposed/architecture/2026-12-13-host-operations.en.md).

- Select trusted built-ins by operation. Supply the [CLI](../plugins/interfaces/cli/README.md) with streams, cancellation and typed operations. Keep presentation in the frontend.
- Keep registration and evidence handoff in composition. Obtain verification from the owner. Never trust caller decisions or expand scope on resume.
- Preserve unknown, partial and cancelled outcomes. Dispose request scopes before setting the exit code. Rebuild before testing installed paths or assembled entries.

## Runtime

Use [Cordis and Agent plugins](../docs/decisions/proposed/architecture/2026-12-13-cordis-host-plugins.en.md) for binding and lifetime changes.

- Use native Cordis Context and Fiber for registration, injection and request lifetimes. Never add a registry, resolver or lifecycle API.
- Depend only on infrastructure and portable local contracts. Define common session interfaces, call mechanics, cancellation and budget primitives. Use ports for external capabilities. Keep plugin lists, filesystem access, domain decisions, business prompts, verdicts and stored records outside Runtime.
- Dispatch only with ready Fibers. Missing, duplicate or cyclic bindings must block model calls and writes. Fingerprint selected dependencies, effective settings and significant order.
- Release each resource once, including on failure or cancellation. Exercise nested scopes, concurrent requests and interruption with synthetic providers.

## Agent support

Follow [package boundaries](../docs/decisions/proposed/architecture/2026-12-19-plugin-packages.en.md) and [native static checks](../docs/decisions/proposed/architecture/2026-12-19-agent-static-checks.en.md).

- Provide only product-agnostic utilities: safe JSON, TOML and YAML parsing, byte counts, executable hashing, process tree cleanup, local access diagnostics and explicit task source reading.
- Never import Cordis, register plugins, list concrete Agent plugins or manage lifetimes.
- Never select product defaults, interpret native Agent fields or emulate product precedence with switches.

## Contracts

Keep common types portable. Edit the owning package’s contract definitions. Regenerate and check contracts. Keep presentation and dictionaries in the frontend.
