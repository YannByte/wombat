export const en = {
  "cli.dependency.limit": "The dependency limit was reached at {location}. Narrow the edit scope or remove unnecessary references.",
  "cli.dependency.contextLimit": "The read-only entry has too many dependencies. Suggest checked the companion files separately. Review the entry before a trial.",
  "cli.dependency.missing": "Missing required dependency ({location}). Restore the file or correct the reference and plan again.",
  "cli.dependency.restricted": "Reference outside the allowed scope ({location}). Use an allowed workspace-relative path and plan again.",
  "cli.dependency.unverified": "Cannot verify a required dependency ({location}). Check the reference, file type, size and read access, then plan again.",
  "cli.dependency.context": "Only the read-only context is affected. You can continue with Suggest. Check the reference. {gap}",
  "cli.agent.failure": "Command failed ({code}). Check the arguments and project scope.",
  "cli.agent.resource": "The Harness request or response exceeds its size limit. Reduce the selected inputs.",
  "common.cancelled": "Cancelled",
  "cli.root.help": "Inspect this workspace with wombat diagnose, select a task with wombat eval or set a goal with wombat improve.\nUse wombat status, wombat pause, wombat cancel, wombat stop and wombat resume to follow a run. Use wombat view to inspect a check.\nUse wombat apply or wombat undo to manage changes. See wombat system --help for system commands.",
  "cli.invalidArgument": "Invalid argument: {value}",
  "cli.language.invalid": "Use --lang once with zh or en. Check WOMBAT_LANG if you omitted --lang."
} as const;
