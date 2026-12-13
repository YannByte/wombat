# User Plugin Instructions

Follow [root rules](../AGENTS.md). This directory owns user plugin resources; .agents/skills/ owns development workflows.

- Ship only plugin/skills/wombat/SKILL.md with matching name and a precise description. Load references only for relevant tasks; colocate Skill metadata and resources.
- Use public CLI contracts. Agent plugins supply capabilities. Improvement owns orchestration. Keep framework setup and Agent selection out of Skill prompts.
- Generate manifests from plugin/package.json and the root version. Preserve skills/<name>/ in the single formal plugin. Source ownership does not prove discovery.
- One Skill serves Chinese and English. Follow the user language; use shared locale copy. Preserve protocol values and source text.
- Use synthetic examples, no credentials or machine-specific paths. Public prose follows the [bilingual workflow](../docs/i18n/workflow.en.md).
- Use the [verification workflow](../.agents/skills/wombat-verify/SKILL.md) for installed Harness acceptance.
- Ship no collection plugin, bridge or automatic Hook registration.
