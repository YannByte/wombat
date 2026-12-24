# 决策记录：CLI 插件与前端文案归属

中文 | [English](2026-12-22-cli-plugin.en.md)

Status: implemented

## 问题

原来的 `apps/cli/` 既装配内置插件，又解析命令、组织结果和生成下一步。当时中英文字典在 `protocol/`，部分提示还由业务代码拼写。产品改一句诊断提示，可能要在三个位置查找。以后即使 CLI、TUI 和 Web 展示同一条发现，命令、快捷键和按钮也需要不同的说明。

## 决定

保留[只交付 CLI](../../proposed/architecture/2026-12-17-cli-only.md)的决定。用户、脚本和 Agent 仍调用 `wombat`。内部已拆成应用宿主和内置前端插件。两者随同一版本构建和安装。移除旧入口和转发路径。本次不增加 TUI、Web、远程接口、插件市场或动态加载。

后续[官方 Skill 提案](../../proposed/architecture/2026-12-22-agent-skill-delivery.md)调整分发范围。[宿主 Native](../../proposed/architecture/2026-12-22-host-native.md)和[双 CLI 提案](../../proposed/architecture/2026-12-22-native-cli.md)为宿主增加独立入口，保留本插件对用户 CLI 的职责。

### 谁启动，谁执行

| 归属 | 职责 |
|---|---|
| 应用宿主 `packages/wombat/` | 持有受信内置清单，启动 CLI，传入参数、输入输出流、取消信号和操作调用接口。按操作选择实现，交给 Runtime 装配。结束时释放作用域并设置进程退出码。 |
| 前端插件 `plugins/interfaces/cli/` | 注册具名命令，解析参数，在本地展示帮助，把请求映射到[操作契约](../../proposed/architecture/2026-12-13-host-operations.md)。从同一结果生成文本或结构化输出，向标准错误写进度，返回退出码。 |
| Runtime 与业务插件 | Runtime 校验绑定并管理调用、取消和回收。业务插件核验范围、权限和版本，保存证据，返回事实、引用、可用操作和缺失条件。 |

宿主通过 Runtime 使用现有的 [Cordis 装配机制](../../proposed/architecture/2026-12-13-cordis-host-plugins.md)。只有前端的 `src/plugin.ts` 负责该插件的注册。帮助和参数错误不启动业务服务。CLI 只能通过注入的接口调用已声明的操作，不能取得插件清单、读取业务存储或直接调用具体实现。移除 CLI 后，测试仍能独立调用业务操作。发行入口缺少前端时须明确报错退出。

本决定将[插件职责](../../proposed/architecture/2026-12-13-plugin-responsibilities.md)中的组件选择和[插件包](../../proposed/architecture/2026-12-19-plugin-packages.md)中的内置清单移至应用宿主。原有的包边界、按需装配和执行授权规则继续适用。前端和字典不参与业务运行指纹。

### 文案随前端维护

产品在 `plugins/interfaces/cli/src/copy/<feature>/` 维护成对的 `zh.ts` 和 `en.ts`。例如，调整诊断结论的措辞和恢复提示只需编辑 `diagnose/` 下的模板。通用提示放在 `common/`。每条消息用稳定的语义键和具名参数表达完整意思。产品用合成结果预览两种语言的实际 CLI 输出，按正常代码审阅流程提交。

命令帮助、诊断摘要和错误提示都从本前端的字典取文案。JSON 中供人阅读的说明可以翻译，程序按结构化字段判断状态，禁止解析文案。

CLI 的 `src/render/` 负责信息顺序、详略和排版。`src/commands/` 负责命令语法、参数转义和下一步命令。模板可解释动作，不能拼装可执行命令、决定动作资格或把未知写成失败。业务插件用稳定的类型和参数描述事实，不保存翻译键或面向某个前端的指令。来源原文、模型输出和证据展示时作为数据插入，不作模板处理。模型提示词影响执行，仍由对应业务插件维护。

例如，复查需要重新指定历史范围时，业务返回 `HISTORY_REQUIRED`、项目、Agent 和支持的取证方式。CLI 解释为什么需要授权，并按能力生成保留 `--project` 和 `--agent` 的提示。仅支持指定记录时提示填写 `--source-ref`。显示提示不读取历史。文本和 JSON 的下一步指向同一范围。

本决定只替换[共享展示语言决策](2026-09-30-localization.md)中字典的归属。`plugins/interfaces/cli/src/language.ts` 保留与具体字典无关的语言选择、类型化插值和切换能力。前端提供字典，沿用[术语表](../../../i18n/terminology.md)和双语检查。文档配对规则不变。将来各前端自行决定文案和交互方式。

宿主路径和语言工具归属见[基础包决策](2026-12-22-package-ownership.md)。

## 考虑过的方案

- 继续由 CLI 装配业务插件可以少一个包，但新增前端时需要依赖 CLI 或重复选择实现的逻辑。
- 独立的 Presentation 插件能复用整段摘要，却要为命令、快捷键和按钮分别处理交互差异。各前端自行维护文案会增加翻译工作，换来独立调整信息顺序和操作提示的空间。

## 影响与验证

[宿主测试](../../../../packages/wombat/tests/frontend.test.ts)替换前端，核对只读引用，验证能力缺失时的派发边界和中断后的回收。安装后的 CLI 仍只接受具名命令。写回和撤销分别授权。

[展示测试](../../../../plugins/interfaces/cli/tests/presentation.test.ts)对照双语输出中的证据和下一步。[文案流程](../../../i18n/product.md)检查键和参数，并预览合成结果。修改模板须保留操作标识、错误码、业务指纹和恢复资格。

[诊断测试](../../../../tests/e2e/diagnosis.test.ts)覆盖跨项目翻页、复查与后续命令。文本和 JSON 均须保留项目、适用的 Agent 和引用。用空格、单引号和中文核验路径转义。
