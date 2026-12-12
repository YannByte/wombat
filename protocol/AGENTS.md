# Protocol Instructions

Follow [root instructions](../AGENTS.md) and the [contract workflow](../docs/development/contracts.en.md).

- Keep runtime sources portable TypeScript with no Node or package dependencies.
- Generate types, schemas and validators from TypeScript contracts. Keep public operation names, result fields and error codes stable unless the contract changes.
- Keep presentation wording in the locale entry. Preserve protocol values and source text across languages.
- Run contract generation after edits and verify the published schemas against the assembled CLI.
