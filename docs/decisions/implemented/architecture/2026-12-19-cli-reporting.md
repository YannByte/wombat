# 决策记录：通过 CLI 审阅结果

中文 | [English](2026-12-19-cli-reporting.en.md)

Status: implemented

## 问题

[离线审阅页](../../rejected/architecture/2026-12-12-local-review-report.md)需要单独维护证据、差异和建议命令的展示模型。项目变更后，已保存的页面可能仍指向过期修订。

## 决定

由 [CLI](../../../guides/cli.md) 查询记录所属插件。用 `report` 查看摘要，用 `view` 查看检查发现，用 `change review` 审阅修订差异。CLI 输出文本或 JSON。读取结果不授予应用修订的权限。

## 考虑过的方案

单文件 HTML 方便浏览长篇对比，但需要额外管理文件输出、浏览器支持、隐私证据和过期命令。

## 影响与验证

原决定移除了独立 HTML 插件和对应协议动作。[单次运行审阅](../../proposed/product/2026-11-20-harness-improvement.md#run-review)取代了排除 HTML 输出的限制。CLI 已支持通过 `report --html` 按需生成只读快照。保留检查和 Skill 评测的本地 JSON 证据，核对运行选择、摘要和修订审阅的只读行为。
