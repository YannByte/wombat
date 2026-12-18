# Plugin instructions

Follow the [plugin responsibilities](../docs/decisions/proposed/architecture/2026-12-13-plugin-responsibilities.en.md). For handoffs check the [core contracts](../docs/decisions/proposed/architecture/2026-12-13-core-plugins.en.md).

- Workspace supplies facts. Rules and Evaluation use them independently. Improvement can request either through public ports. Never import another plugin’s implementation or read its storage.
- Split for independent ownership, replacement, activation or lifetime. Identify the consumer, narrow port and operations that survive removal. Keep helpers with their owner. One package can contain several plugins.
- Register in `plugin.ts` with Cordis `defineComponent`, `inject` and `ctx.provide`. Keep domain code independent of Cordis. Leave selection to trusted composition and lifetimes to Cordis. No second registry, resolver, scope manager or global lookup.
- Bind only required capabilities. Preserve reads without models or trials. Fail before side effects on missing dependencies. Never silently switch Agent or model.
- Check removal, replacement, cancellation and recovery. Revise affected behavior fingerprints only.
