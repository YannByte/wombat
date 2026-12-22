export const en = {
  "cli.native.criterion": "required criteria",
  "cli.native.probe": "probes",
  "cli.native.mixed": "required criteria and probes",
  "cli.native.coverage": "Checks ({unit}) · Executed {executed}/{planned} · conclusive {conclusive} · unconfirmed {unknown} · pass rate {rate} · execution {execution} · verdict {verdict}",
  "cli.native.record": "This record is incompatible or damaged. Preserve it and create a new plan.",
  "cli.native.help": "Use --project PATH, --json or --fields. Lists support --jsonl. Save, import, create and confirm update local records. Plans do not start trials. Check settings with wombat agents, then use wombat resume ID to run within budget.",
  "cli.native.omitted": "{count} omitted. Use --jsonl for the list.",
  "cli.native.more": "Preview shortened. Use --json for details.",
  "cli.native.field": "Check field {field} and the command help.",
  "cli.native.cases": "No matching active cases. Run wombat case list or wombat case save --help.",
  "cli.native.policy": "Host policy denied {step}. Narrow the requested operation.",
  "cli.native.diff": "Incomparable runs. Inspect the scope, revisions and missing evidence with wombat suite results ID.",
  "cli.native.budget": "Sessions · minimum {minimum}, estimated {estimated}, allowed {allowed}",
  "cli.native.short": "INSUFFICIENT_BUDGET · Some trials or reviews may not finish.",
  "cli.native.invalid": "Check the selected inputs and object versions. Use --help for command arguments.",
  "cli.native.conflict": "The selected revision, materials or scope changed. Inspect the current state and make a new plan."
} as const;
