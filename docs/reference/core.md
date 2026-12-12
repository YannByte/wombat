# 改动状态

中文 | [English](core.en.md)

改动状态保存在[本机数据目录](privacy.md)下的 `changes-v2`。应用与撤销核对候选修订和文件指纹，按工作区串行化写入。每次写入先保存意图，中断后按实际文件指纹恢复或报告冲突。

检查记录、改动状态与 Skill 验证报告分别保存在 `checks-v1`、`changes-v2` 和 `skill-evaluations-v1`。工作区锁串行化共用改动模块中的已审阅写入，引擎总览见[引擎参考](engine.md)。
