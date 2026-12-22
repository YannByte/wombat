export const zh = {
  "cli.dependency.limit": "核验到 {location} 时，依赖数量已超限。请缩小编辑范围或精简不必要的引用。",
  "cli.dependency.contextLimit": "只读入口的依赖过多，Suggest 已单独核验配套文件。请在试跑前检查入口依赖。",
  "cli.dependency.missing": "缺少必需依赖（{location}）。请恢复文件或修正引用路径，再重新规划。",
  "cli.dependency.restricted": "引用超出允许的文件范围（{location}）。请改用工作区内允许访问的相对路径，再重新规划。",
  "cli.dependency.unverified": "无法核验必需依赖（{location}）。请检查引用、文件类型、大小和读取权限，再重新规划。",
  "cli.dependency.context": "仅影响只读上下文，可继续生成建议。请检查引用。{gap}",
  "cli.agent.failure": "命令失败（{code}）。请检查参数和项目范围。",
  "cli.agent.resource": "Harness 请求或响应超出大小限制。请减少选定的输入。",
  "common.cancelled": "已取消",
  "cli.root.help": "用 wombat diagnose 检查工作区，wombat eval 选择任务，wombat improve 提出改进目标。\n用 wombat status 查看进度，wombat pause 暂停，wombat cancel 取消在途调用，wombat stop 结束运行，wombat resume 继续，wombat view 查看检查结果。\n用 wombat apply 应用修订，wombat undo 撤销。系统命令见 wombat system --help。",
  "cli.invalidArgument": "无效参数：{value}",
  "cli.language.invalid": "请用 --lang 指定一次 zh 或 en。未指定时请检查 WOMBAT_LANG。"
} as const;
