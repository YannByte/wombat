# Runtime instructions

Follow [root instructions](../AGENTS.md) and [Cordis and Agent plugins](../docs/decisions/proposed/architecture/2026-12-13-cordis-host-plugins.en.md).

- Use native Cordis Context and Fiber for registration, injection and request lifetimes. Keep cancellation and shared budget primitives here. Do not add a plugin registry, dependency resolver or lifecycle API. Depend only on the protocol and infrastructure. Use ports for external capabilities. Keep domain decisions, filesystem access and concrete plugin lists outside Runtime.
- Require ready Cordis fibers before dispatch. Missing, duplicate and cyclic bindings must block model calls and workspace writes. Fingerprint only selected dependencies. Keep significant ordering and effective settings.
- Scope resources to their owner. Release each once on failure or cancellation. Check nested scopes, concurrent requests and interrupted work with synthetic providers.
- Own common call mechanics. Leave prompts, verdicts and domain storage ports to consumers.
