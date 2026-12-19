# Skill Instructions

- Use `<kebab-name>/SKILL.md` under `skills/` with a matching frontmatter name and a clear trigger. State the task, authority and constraints. Link product facts to their owners.
- Explain when to open each reference. Load only relevant details. Short Skills need no router.
- Keep resources with their Skill. Exclude private data and absolute paths. Link shared build or CI dependencies.
- Give scripts one `corepack pnpm` entry. Resolve paths independently of caller cwd, validate arguments and bound subprocesses. Avoid dependencies on unrelated Skills.
- Read scripts only for edits or diagnosis. Test changed scripts. Cover valid and invalid input when changing checks.
