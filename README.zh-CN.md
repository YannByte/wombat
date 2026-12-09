<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · 检查和改进 Agent Harness

中文 | [English](README.md)

Wombat 是一个用于改进 Agent Harness 的本地插件。项目指令里引用了不存在的文件，或者 Agent 做发布时总漏掉安装验证，都可以从当前工作区查起。Wombat 能定位指令、Skill、Hook 和工作流引用中的问题，也能用同一个任务比较指令改动前后的交付结果。

## 安装

**正式版：[`v0.9.0`](https://github.com/YannByte/wombat/releases/tag/v0.9.0)。**

安装前，先查看安装指南中支持的 Agent 和本地命令行要求。下面的命令安装正式版。工作区检查与复查已在 `main` 实现，尚未进入正式版。

macOS 或 Linux

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --plugin
```

Windows PowerShell

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.ps1))) -Plugin
```

安装完成后，在目标工作区打开新的 Agent 对话，调用 `$wombat:wombat`。插件未出现时，用 `wombat system doctor --json` 查看安装和发现状态。[安装指南](docs/guides/installation.md)

## 怎么用

### 找出配置里的具体问题

Wombat 可以检查当前工作区中受支持的 Agent 配置。先做只读检查，结果会列出问题位置、判断依据和可用的修复差异。

> $wombat:wombat 检查当前工作区的 Agent 配置，看看项目指令或 Skill 有没有引用不存在的文件。能修的先给我看差异。

审阅差异并授权应用后，让 Wombat 复查原问题。需要撤销时，使用应用回执。Hook 是否实际触发、权限是否实际生效，需要宿主提供证据。[插件指南](docs/guides/plugin.md)

### 用真实任务验证指令改动

选一个能复现的任务，说明想改进什么、哪些步骤必须保留。Wombat 在相同条件下对照当前指令和候选改动，展示交付物、检查结果和文件差异。

> $wombat:wombat 用同一个本地发布任务比较当前指令和候选改动。检查是否补上安装验证，同时保留原有打包步骤。

审阅结果后再授权应用，并在新会话验证指令是否加载。该流程需要 Apple 芯片 Mac、已登录且受支持的本地 Agent，以及工作区根目录的 `AGENTS.md`。[试跑指南](docs/guides/plugin.md#harness-trial)

## 平台与数据

发行包支持 macOS arm64/x64、Linux glibc arm64/x64 和 Windows x64。配置检查在本机执行。试跑时，Agent 会把选定材料发送给模型服务，报告和撤销记录保存在本机。[隐私说明](docs/reference/privacy.md)

## 更新

重新执行上面的安装命令，可以更新 Wombat 及其插件。保留指定版本或自定义安装目录的选项。

更新选项和仅更新运行时的方式见[安装指南](docs/guides/installation.md)。

## 帮助与贡献

反馈时说明遇到的问题和所用工具。可以省略私有日志。[问题反馈](https://github.com/YannByte/wombat/issues) · [安全政策](.github/SECURITY.zh-CN.md) · [源码构建与贡献](.github/CONTRIBUTING.zh-CN.md) · [CLI 指南](docs/guides/cli.md)

## 许可证

[MIT](LICENSE) · [第三方声明](licenses/THIRD_PARTY_NOTICES.md)
