# Wombat 插件源文件

中文 | [English](README.md)

试跑计划、审阅、应用、加载检查和撤销的操作说明请见[插件指南](../docs/guides/plugin.md)和[模块指令](AGENTS.md)。

`plugin/skills/wombat/` 是唯一用户主 Skill，按任务加载参考；开发工作流位于 `.agents/skills/`。元数据由 `plugin/package.json` 与 `agents/openai.yaml` 维护，版本号由根清单统一维护。主 Skill 的[共用规则](skills/wombat/SKILL.md)使用清楚、简洁的中英文，不要求严格词典匹配。

这里的用户插件负责交互。执行 Agent、评阅能力和编排策略的分工见[架构](../docs/development/architecture.md)。主 Skill 只通过公开入口使用已交付能力。

## 构建与安装

```sh
corepack pnpm build
codex plugin marketplace add ./dist/skill
codex plugin add wombat@wombat-local
```

构建只生成 `dist/skill/plugin` 与单条本地 marketplace，发行包使用 `lib/skill`。`wombat-runtime.json` 绑定内容哈希、版本和所需能力。没有独立 Skill 副本或采集插件资源。Codex 管理安装、更新和移除；`wombat system update` 只更新运行时，完整更新见[安装指南](../docs/guides/installation.md)。

## 验证边界

`corepack pnpm verify:skill-native -- --output-dir /tmp/wombat-native --codex-bin /absolute/path/to/codex` 在隔离配置中验证插件安装、发现和兼容性。

构建后使用 `corepack pnpm test:integration` 验证已装配入口的检查、审阅、应用、复查与撤销。
