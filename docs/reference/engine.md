# Harness 引擎参考

中文 | [English](engine.en.md)

引擎协调工作区检查、候选审阅与写入，以及 Skill 验证。检查证据、确切候选修订、回执和 Skill 验证报告保存在 Wombat 本机数据目录。进程中断后，先审阅改动状态再重试写入。

宿主适配器提供静态事实及原生观察。各宿主支持的验证范围见 [Skill 候选验证](../guides/cli.md)。公开字段与校验见[生成契约](../development/contracts.md)。
