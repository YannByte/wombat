export const zh = {
  "cli.native.criterion": "必选验收项",
  "cli.native.probe": "触发探针",
  "cli.native.mixed": "必选验收项与触发探针",
  "cli.native.coverage": "检查项（{unit}） · 已执行 {executed}/{planned} · 有结论 {conclusive} · 证据不足 {unknown} · 通过率 {rate} · 执行状态 {execution} · 验收结论 {verdict}",
  "cli.native.record": "记录版本不兼容或内容已损坏。请保留原记录并重新规划。",
  "cli.native.help": "用 --project 指定项目，用 --json 或 --fields 控制输出，列表支持 --jsonl。保存、导入、创建和确认会更新本地记录。预览不会启动试跑。可先用 wombat agents 检查环境，再用 wombat resume ID 按预算执行。",
  "cli.native.omitted": "省略 {count} 项，用 --jsonl 读取列表。",
  "cli.native.more": "已缩短预览，用 --json 查看详情。",
  "cli.native.field": "请检查字段 {field}，用 --help 查看命令用法。",
  "cli.native.cases": "没有匹配的有效用例。请运行 wombat case list 或 wombat case save --help。",
  "cli.native.policy": "宿主策略限制了 {step}，请缩小操作范围。",
  "cli.native.diff": "两次运行不可比。请用 wombat suite results ID 核对范围、版本和缺失证据。",
  "cli.native.budget": "会话数 · 最低 {minimum}，预计 {estimated}，允许 {allowed}",
  "cli.native.short": "INSUFFICIENT_BUDGET · 部分试跑或评阅可能无法完成。",
  "cli.native.invalid": "请核对输入、对象和版本，用 --help 查阅参数。",
  "cli.native.conflict": "选定版本、材料或范围已变化。请检查当前状态，重新规划。"
} as const;
