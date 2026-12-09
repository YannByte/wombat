<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · 改进你的 Codex Harness

中文 | [English](README.md)

Wombat 是一个本地 Codex 插件。它用同一个任务比较工作区指令的不同版本，展示产物、检查结果和文件差异。审阅后可应用候选，验证新会话加载，或撤销改动。

## 安装 Wombat

**正式版：[`v0.9.0`](https://github.com/YannByte/wombat/releases/tag/v0.9.0)。**

先安装支持原生插件的 Codex，确保本机可用 `codex` 命令。试跑使用现有 Codex 登录。

在 macOS 或 Linux 上安装 Wombat 与插件。

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --plugin
```

在 Windows PowerShell 中安装。

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.ps1))) -Plugin
```

## 用一个任务比较改动

在 Apple 芯片 Mac 上，打开包含根目录 `AGENTS.md` 的工作区，在新 Codex 对话中提出一个任务。说明要改进的行为、必须保留的行为，以及可以用于试跑的文件。

> $wombat:wombat 用同一个本地发布任务比较当前项目指令和候选改动。验证试跑是否补上安装检查，并保留正常打包步骤。

查看差异和证据，再决定是否应用。[插件指南](docs/guides/plugin.md#harness-trial)说明试跑范围及撤销方式。[CLI 指南](docs/guides/cli.md)提供结构化入口。

## 平台与隐私

发行包支持 macOS arm64/x64、Linux glibc arm64/x64 和 Windows x64。工作区试跑目前要求 macOS arm64 上已登录的本机 Codex。试跑通过 Codex 发送选定材料，试跑状态和产物保存在本机。[隐私说明](docs/reference/privacy.md)

## 更新

重新执行上面的安装命令，可以更新 Wombat 与 Codex 插件。保留指定版本或自定义安装目录的选项。

更新选项和仅更新运行时的方式见[安装指南](docs/guides/installation.md)。

## 帮助与贡献

[反馈问题或需求](https://github.com/YannByte/wombat/issues)时，描述现象与所用工具，无需提供私有日志。安全问题按[安全政策](.github/SECURITY.zh-CN.md)报告。源码开发见[贡献指南](.github/CONTRIBUTING.zh-CN.md)。

## 许可证

[MIT](LICENSE)。依赖许可证见[第三方声明](licenses/THIRD_PARTY_NOTICES.md)。
