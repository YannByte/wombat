# Client Instructions

Follow [root instructions](../AGENTS.md) and the [delivery workflow](../docs/development/workflow.en.md). Public entries and limitations belong in the [module README](../docs/reference/client.en.md).

- Generate src/generated/ TS types, schemas, and validators from TypeScript contract definitions. Change the source, never generated files to alter public semantics.
- Keep src/index.ts injectable and free of Node/terminal dependencies. src/node/ owns state paths, subprocess cancellation, timeouts, output bounds, and cleanup.
- Validate requests/responses at trust boundaries. Match published protocol versions, operations, and error codes; never disguise unknown fields or failures as success.
- For generated-contract changes, rebuild the client before client tests, typechecks, and assembled integration tests. Do not test stale dist.
