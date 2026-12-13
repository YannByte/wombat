# Plugin instructions

Follow the [root instructions](../AGENTS.md) and [plugin responsibilities](../docs/decisions/proposed/architecture/2026-12-13-plugin-responsibilities.en.md).

- Keep Inspection and Evaluation independent. Both read Workspace. Improvement can use both.
- Before splitting, identify the decision owner, consumer, narrow port and operations that must survive removal. Split for independent ownership, replacement, activation or lifetime. Keep steps and helpers with their owner. A package can contain several plugins.
- Register through native Cordis in each implementation's `plugin.ts`. Use `defineComponent`, `inject` and `ctx.provide`. Leave selection to trusted composition and lifetimes to Cordis. Never add a second registry, resolver or scope manager.
- Keep domain code independent of Cordis. Use public contracts and injected ports. Never import another plugin's implementation, access its storage or use global lookup to bypass dependencies.
- Bind only what the operation needs. Keep reads available without trial or model capabilities. Fail affected operations before side effects. Never substitute an Agent or model silently.
- Keep authorization, budgets and final decisions with their owners. Verify replacement, absence, cancellation and recovery. Update behavior revisions for relevant changes and preserve unrelated fingerprints.
