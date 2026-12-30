# 设计参考与致谢 / Design references and acknowledgments

感谢以下开源项目的作者和贡献者。 / We thank the authors and contributors of these open-source projects.

| 项目 / Project | Wombat 如何使用 | How Wombat uses it |
|---|---|---|
| [Mole](https://github.com/tw93/Mole) · [Skill](https://github.com/tw93/Mole/blob/main/skills/mole/SKILL.md) | 借鉴先分析现状、按需审阅和由用户决定是否执行的交互。Wombat 用任务对照验证行为变化。 | Mole informed how users inspect the current state, review details on demand and decide whether to act. Wombat checks behavior through task comparisons. |
| [Harness²](https://github.com/google-research/harness2/tree/6868817518876de8fd170c6a8354daca273b6191) | 改进方法沿用提案、试跑、组合和最终回选。角色提示词与领域指导改编自该版本。 | The improvement method follows Propose, Probe, Compose and final selection. Wombat adapts the role prompts and domain guidance from this revision. |
| [Pi](https://github.com/earendil-works/pi) | 借鉴小内核与扩展分工，将会话与单次执行分开管理。 | Pi informed the separation of the core from extensions and the distinction between a session and a single run. |
| [Cordis](https://github.com/cordiverse/cordis) | Runtime 直接使用 Cordis 注册插件、注入依赖，并在作用域结束时释放资源。 | Runtime uses Cordis to register plugins, inject dependencies and release resources when a scope ends. |
| [Playwright CLI](https://github.com/microsoft/playwright.dev/blob/main/agent-cli/skills.mdx) · [Agent Skills](https://agentskills.io/specification) | 借鉴简短入口与配套参考文件的组织方式。场景指引随 Skill 分发，按需读取。 | The proposed Skill uses a short entry and bundled reference files that Agents read on demand. |
| [Vercel agent-browser](https://github.com/vercel-labs/agent-browser/blob/main/skills/agent-browser/SKILL.md) | 参考其处理版本差异的思路。Wombat 拟用本机命令帮助和结构化结果核对执行细节。 | Its approach to version drift informed the proposal to check execution details against local command help and structured results. |
| [OpenAI · Build skills](https://learn.chatgpt.com/docs/build-skills) | 参考 Codex 的显式选择、隐式匹配和描述可见性限制，单独验收自然点名。 | Codex selection, implicit matching and description visibility inform the separate tests for conversational requests that name Wombat. |
| [OpenAI · Plugin architecture](https://developers.openai.com/plugins/concepts/plugins) · [Package your plugin](https://developers.openai.com/plugins/build/plugins) | 参考 Codex 的清单、Skill 组合与可选 Hook。宿主插件分发和本机程序可用性分别验收。 | Codex manifests, Skill packaging and optional Hooks inform separate checks for host distribution and local executable availability. |
