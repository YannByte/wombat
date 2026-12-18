# 安装与更新 Wombat

中文 | [English](installation.en.md)

Wombat `v1.0.0-alpha.5` 支持 macOS arm64/x64、Linux glibc arm64/x64 和 Windows x64。安装内容已包含运行所需组件，无需开发工具或 API Key。

## 安装 CLI

安装 Alpha 预览版时，请按操作系统选择[快速开始中的安装命令](../../README.zh-CN.md#quick-start)。保留命令中的版本号。省略版本号会查找稳定版。

打开新终端，运行 `wombat --version` 核对版本。若找不到命令，检查安装目录下的 `bin` 是否在 PATH 中。进入项目目录，运行 `wombat check` 检查工作区。静态检查无需安装 Agent 或调用模型。

运行 `wombat system doctor --json` 查看安装状态。该命令只检查 CLI 安装、PATH 和运行时。退出码 0 表示通过，2 表示有警告，1 表示失败。按结果中的建议修复后重新检查。

## 更新

更新 CLI 会保留现有的 Agent 配置和插件。请从旧安装命令中移除 `--plugin`、`--plugin-only` 或 PowerShell 的 `-Plugin`、`-PluginOnly`。

将 `VERSION` 换成目标预览版的版本号。先检查更新。

```sh
wombat system update --check --version VERSION
```

确认版本后执行更新。

```sh
wombat system update --version VERSION
```

## 安装指定版本

安装预发行版本时必须指定版本。macOS 或 Linux 使用 `--version VERSION`，Windows 使用 `-Version VERSION`。预发行版本不会替代最新稳定版。

如需修改安装目录，macOS 或 Linux 使用 `--prefix PATH`，Windows 使用 `-Prefix PATH`。
