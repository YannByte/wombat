# Runtime instructions

Use [Cordis and Agent plugins](../docs/decisions/proposed/architecture/2026-12-13-cordis-host-plugins.en.md) for binding and lifetime changes.

- Use native Cordis Context and Fiber for registration, injection and request lifetimes. Never add a registry, resolver or lifecycle API.
- Depend only on protocol and infrastructure. Define common session interfaces, call mechanics, cancellation and budget primitives. Use ports for external capabilities. Keep plugin lists, filesystem access, domain decisions, prompts, verdicts and storage ports outside Runtime.
- Dispatch only with ready Fibers. Missing, duplicate or cyclic bindings must block model calls and writes. Fingerprint selected dependencies, effective settings and significant order.
- Release each resource once, including on failure or cancellation. Exercise nested scopes, concurrent requests and interruption with synthetic providers.
