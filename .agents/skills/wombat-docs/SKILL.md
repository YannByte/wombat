---
name: wombat-docs
description: Restructure or maintain Wombat documentation, scoped instructions, and decision records; verify ownership, current facts, bilingual changes, and repository checks.
---

# Wombat Documentation Maintenance

Identify the reader’s task and the owner in the [documentation instructions](../../../docs/AGENTS.md). For local corrections inspect the owner and incoming references. Open additional material by task.

- For instructions, follow [the instruction chain](../../../AGENTS.md#read-by-task). Keep standing constraints in the narrowest applicable `AGENTS.md` and procedures in the relevant Skill. Read [Skill instructions](../../AGENTS.md) and check both routes for conflicts.
- For restructuring, read [maintenance instructions](references/maintenance.md).
- For root README changes, follow [README guidance](references/readme.md).
- For decision lifecycle or consolidation, use [decision maintenance](references/decisions.md).
- For paired pages, follow [bilingual maintenance](references/translation.md). Record reviewed pairs only. Never start translation agents automatically.

When a decision changes module boundaries or data flow, update [Wombat architecture](../../../docs/development/architecture.en.md) in both languages. Explain how the agreed design works there. Keep tradeoffs and outstanding acceptance in the decision. Verify current behavior before changing a user guide or reference.

Preserve unique rationale, limitations, unfinished acceptance and untouched translations. Use [wombat-verify](../wombat-verify/SKILL.md) to select checks. For instructions and Skills capture the baseline before editing.

Report owners changed, duplication removed, checks actually run, and unverified operations in the task. Do not add a maintenance ledger.
