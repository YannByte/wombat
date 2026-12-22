# Protocol instructions

Follow the [contract workflow](README.md) and [copy rules](../docs/i18n/product.en.md).

- Keep runtime sources portable TypeScript without Node or package dependencies. Preserve operation names, result fields and error codes unless the contract changes.
- Generate schemas, types and validators from TypeScript definitions after contract edits. Check drift and verify published schemas against the assembled CLI.
- Keep locale utilities independent of frontend dictionaries. Preserve protocol values and source text across languages.
