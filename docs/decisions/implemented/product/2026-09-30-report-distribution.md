# 决策记录：报表分布与完整范围查询

中文 | [English](2026-09-30-report-distribution.en.md)

Status: implemented

字段语义由[契约](https://github.com/YannByte/wombat/blob/11d7b11ceeffb021a8c1fbc5b1e9c37741e0404d/docs/development/contracts.en.md)维护，当前 Web 导航见[前端说明](../../../development/architecture.md)。

## 问题

分布条、占比及峰值必须描述整个筛选范围；对当前页再次聚合会使翻页改变刻度。日期小计与模型行使用同一行分页时，还会把一个日期组拆到两页。报表关联的对话需要同时表达所选范围与完整对话，不能用所选片段的消耗改变完整对话排序。

## 决定

内核在分页前计算 distribution 元数据、Token share 和 costShare，公开给 CLI/Web 共用。金额占比使用完整范围已计价小计；未知金额不按零，零分母返回缺失。未计价 Token 按计量的未知价格分项计数，不重复计入推理 Token，缺少分类事实时返回缺失。

usage 显式 presentation 为 distribution 或 details 时按时段分页，details 包含所选时段全部模型/强度行；省略 presentation 保留逐行分页，用于逐行及候选列表查询。matchedUsage 与 threadUsage 分别保留所选片段和完整任务量，具体排序由当前查询契约规定。展示入口负责指标、展示方式和导航状态，通过生成契约查询；不自行汇总隐藏页。

## 考虑过的方案

曾考虑在界面聚合当前页，无法得到隐藏页的最大值、并列峰值及分母，因此改为完整范围元数据。也考虑维持所有查询逐行分页，但显式明细会拆日期组；采用可选 presentation 区分分页单位，支持不同查询目的。

## 影响与验证

Rust DTO 生成 TS/Schema 与校验器，无新增依赖。合成查询验证翻页刻度和份额不变、明细不拆组、未计价分项及完整对话关联。当前入口验收不能由退役终端的渲染测试代替。
