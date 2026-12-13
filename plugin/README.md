# Wombat plugin source

English | [中文](README.zh-CN.md)

See the [plugin guide](../docs/guides/plugin.en.md) for trial planning, review, application, load checks, and undo. See [module instructions](AGENTS.md) for development.

`plugin/skills/wombat/` is the single user Skill, with task references loaded as needed. Development workflows stay in `.agents/skills/`. `plugin/package.json` and `agents/openai.yaml` own metadata; the root manifest alone owns the version. The main Skill’s [shared rules](skills/wombat/SKILL.md) favor clear, concise Chinese and English without strict dictionary matching.

The user plugin handles interaction. The [architecture guide](../docs/development/architecture.en.md) explains how executing Agents, review capabilities, and orchestration strategies interact. The main Skill uses delivered capabilities through public entry points only.

## Build and install

```sh
corepack pnpm build
codex plugin marketplace add ./dist/skill
codex plugin add wombat@wombat-local
```

Build produces only `dist/skill/plugin` and one local marketplace entry. Archives use `lib/skill`. `wombat-runtime.json` binds content hashes, version and required capabilities. There is no standalone Skill copy or collection-plugin resource package. Codex manages installation, updates and removal. `wombat system update` updates only the runtime; see [installation](../docs/guides/installation.en.md) for complete updates.

## Verification boundaries

`corepack pnpm verify:skill-native -- --output-dir /tmp/wombat-native --codex-bin /absolute/path/to/codex` verifies plugin installation, discovery and compatibility in an isolated profile.

After building, use `corepack pnpm test:integration` to verify check, review, apply, recheck, and undo through the assembled installation.
