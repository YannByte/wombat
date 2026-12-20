# 设计参考与致谢 / Design references and acknowledgments

感谢以下三个开源项目的作者和贡献者。 / We thank the authors and contributors of these three open-source projects.

| 项目 / Project | Wombat 如何使用 | How Wombat uses it |
|---|---|---|
| [Harness²](https://github.com/google-research/harness2/tree/6868817518876de8fd170c6a8354daca273b6191) | 改进方法沿用提案、试跑、组合和最终回选。角色提示词与领域指导改编自该版本。 | The improvement method follows Propose, Probe, Compose and final selection. Wombat adapts the role prompts and domain guidance from this revision. |
| [Pi](https://github.com/earendil-works/pi) | 借鉴小内核与扩展分工，将会话与单次执行分开管理。 | Pi informed the separation of the core from extensions and the distinction between a session and a single run. |
| [Cordis](https://github.com/cordiverse/cordis) | Runtime 直接使用 Cordis 注册插件、注入依赖，并在作用域结束时释放资源。 | Runtime uses Cordis to register plugins, inject dependencies and release resources when a scope ends. |
