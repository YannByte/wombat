# Plugin instructions

Follow [plugin responsibilities](../docs/decisions/proposed/architecture/2026-12-13-plugin-responsibilities.en.md), [package boundaries](../docs/decisions/proposed/architecture/2026-12-19-plugin-packages.en.md) and [core contracts](../docs/decisions/proposed/architecture/2026-12-13-core-plugins.en.md).

- Give each core plugin and replaceable implementation its own workspace package, dependencies, public entry, build and tests. Keep category directories free of manifests and aggregate exports. Keep helpers with their owner.
- Identify the consumer, minimum port and operations that survive removal. Workspace supplies facts to Rules and Evaluation. Improvement uses public ports. Never import another plugin’s implementation or read its storage.
- One package can register multiple Cordis components in `src/plugin.ts` with `defineComponent`, `inject` and `ctx.provide`. Keep domain code independent of Cordis. The trusted CLI selects plugins. Cordis manages lifetimes. No second registry, resolver, lifecycle manager or global lookup.
- Bind only required capabilities. Preserve reads without models or trials. Fail before side effects on missing dependencies. Never silently switch Agent or model.
- Test removal, replacement, cancellation and recovery. Revise only affected behavior fingerprints.
