# 安装与更新 Wombat

中文 | [English](installation.en.md)

Wombat `v1.0.0-alpha.8` 仅提供 macOS arm64/x64 安装包。安装脚本会选择适合本机的版本。安装内容已包含运行所需组件，无需开发工具或 API Key。

## 安装 CLI

安装 Alpha 预览版时，请运行[快速开始中的安装命令](../../README.zh-CN.md#quick-start)。保留命令中的版本号。省略版本号会查找稳定版。

打开新终端，运行 `wombat --version` 核对版本。若找不到命令，检查安装目录下的 `bin` 是否在 PATH 中。进入项目目录，运行 `wombat diagnose` 检查工作区。静态检查无需安装 Agent 或调用模型。

运行 `wombat system doctor --json` 查看安装状态。该命令只检查 CLI 安装、PATH 和运行时。退出码 0 表示通过，2 表示有警告，1 表示失败。按结果中的建议修复后重新检查。

## 在 Codex 内使用 Native（预览）

确保终端能运行支持本地插件市场的 Codex CLI。运行[快速开始](../../README.zh-CN.md#quick-start)中带 `--codex` 的安装命令。脚本会校验对应架构的插件包，在默认目录 `~/.local/share/wombat/codex` 注册本地市场，并通过 Codex 安装插件。插件包含一个 Skill、五份场景指引、`wombat-native` 和运行时。无需安装用户 CLI，也不会修改 PATH。

更新时，用原安装目录重新运行带 `--codex` 的命令。若 `wombat-local` 已指向源码版或其他目录，先用 `codex plugin list -m wombat-local --json` 核对来源。仅在决定切换后，运行 `codex plugin remove wombat@wombat-local` 和 `codex plugin marketplace remove wombat-local`，再安装发布版。

在项目内新开会话，选择 `$wombat:wombat`，输入「检查本项目的测试指令，只做静态诊断」。核对问题、依据和未检查的范围。若入口缺失，检查 Plugin 启用状态。若程序缺失、无执行权限或协议版本不符，停止相关操作，检查安装来源和平台。可继续讨论可见信息。运行 `codex plugin remove wombat@wombat-local` 卸载 Plugin。保留本地市场目录供后续使用。

## 更新

更新 CLI 会保留现有的 Agent 配置和插件。请从旧安装命令中移除 `--plugin` 和 `--plugin-only`。

将 `VERSION` 换成目标预览版的版本号。先检查更新。

```sh
wombat system update --check --version VERSION
```

确认版本后执行更新。

```sh
wombat system update --version VERSION
```

## 安装指定版本

安装预发行版时必须用 `--version VERSION` 指定版本。预发行版不会替代最新稳定版。要自定义安装目录，添加 `--prefix PATH`。
