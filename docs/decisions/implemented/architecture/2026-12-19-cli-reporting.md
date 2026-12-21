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

删除 HTML 插件、协议动作和对应命令选项。保留检查和 Skill 评测的本地 JSON 证据。CLI 测试验证旧选项被拒绝，集成测试核对运行选择、摘要和修订审阅的只读行为。

[单次运行审阅提案](../../proposed/product/2026-12-20-run-review.md)拟重新允许按需生成只读 HTML 快照。该提案保留 CLI 查询与授权边界，本决策在提案交付前仍然适用。
