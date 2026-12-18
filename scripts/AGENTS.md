# Development Script Instructions

Scripts own checks, generators and assembly. Keep product rules in their modules.

- Use TypeScript and Node. Justify executable `.mjs` exceptions. Preserve validation and evidence when converting scripts.
- Default to read-only checks. Give generation, confirmation and publication explicit entries. Share repeatable operations through root package scripts and wire checks into aggregates and CI.
- Source checks use locked dependencies without dist, real Agent logs or user settings. Artifact checks require a build and fail on missing outputs. `test:repo` covers tool tests in `*.test.ts` and `*.test.mjs`. Verify products and installs separately.
- Test changed acceptance rules with isolated valid and invalid fixtures. Require actionable errors and nonzero failure exits. Never damage the checkout to induce failure or disable checks globally. Justify narrow exceptions.
- Use native absolute fixture paths. Declare foreign path syntax in recorded tests. Check every target platform.
- Clean temporary files and report completed stages. Revalidate identities before resuming Git or external mutations. Never replace published identities.
