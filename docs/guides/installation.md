# 安装与更新 Wombat

中文 | [English](installation.en.md)

Wombat `v1.0.0-alpha.11` 仅提供 macOS arm64/x64 安装包。安装脚本会选择适合本机的版本。安装内容已包含运行所需组件，无需开发工具或 API Key。

## 安装 CLI

安装 Alpha 预览版时，请运行[快速开始中的安装命令](../../README.zh-CN.md#quick-start)。保留命令中的版本号。省略版本号会查找稳定版。

打开新终端，运行 `wombat --version` 核对版本。若找不到命令，检查安装目录下的 `bin` 是否在 PATH 中。进入项目目录，运行 `wombat diagnose` 检查工作区。静态检查无需安装 Agent 或调用模型。

运行 `wombat system doctor --json` 查看安装状态。该命令只检查 CLI 安装、PATH 和运行时。退出码 0 表示通过，2 表示有警告，1 表示失败。按结果中的建议修复后重新检查。

## 可选 Skill

能运行终端命令的 Agent 可以直接使用 `wombat`。需要指引时，从对应修订的 [SKILL.md](../../plugins/interfaces/cli/skill/wombat/SKILL.md) 或已安装版本的 `skills/wombat` 复制到宿主的 Skill 目录，例如 `.agents/skills/wombat/SKILL.md`。保留已有文件。停用时只移除自己复制的文件。安装不会注册插件市场。

用 `wombat --version` 和对应命令的 `--help` 核对能力。缺少命令时保留草案，安装兼容的 CLI 后继续。无法委派或隔离时保留该步待办。

## 从本地源码安装

在 macOS 上使用 [github-release.ts](../../scripts/github-release.ts) 指定的 Node 版本。在仓库根目录依次运行 `corepack pnpm install --frozen-lockfile` 和 `corepack pnpm install:local`。命令在 `dist/github` 构建并验证一个本机 CLI 安装包，默认装到 `~/.local`，不修改 PATH，不发布。

追加 `-- --prefix <path>` 指定绝对安装路径。找不到匹配的 Node 许可证时，用 `-- --runtime-license <file>` 指定。用 `wombat system doctor --json` 核对安装。

## 更新

更新 CLI 会保留 Agent 配置和自行复制的 Skill。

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
