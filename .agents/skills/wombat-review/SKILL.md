---
name: wombat-review
description: Review Wombat code changes, audit decision implementation against acceptance criteria, or check documentation and decision maintenance. Use for PRs, branches, working trees and delivery audits, including reviews with no diff.
---

# Wombat review

Follow the [instruction chain](../../../AGENTS.md#read-by-task). Run `corepack pnpm skills:scope` to identify the revision and local changes. A review authorizes inspection and checks. Edit or publish only when requested.

- **Code review.** Use the requested baseline. Read [the review procedure](references/review.md). Identify regressions, affected callers and missing tests for changed behavior.
- **Decision review.** Start with the [requested decision](../../../AGENTS.md#implement-or-review-a-decision), even with a clean working tree. Compare every in-scope criterion with current behavior. A proposed status alone does not defer a requested requirement. Report what works, what is missing and what lacks evidence.
- **Documentation review.** For ownership, lifecycle, moves or consolidation, follow [documentation checks](references/documentation.md).

Combine these checks when the request spans them. Keep delivery gaps separate from regressions introduced by a patch. Follow [the verification workflow](../../../docs/development/workflow.en.md#verification). Read [reporting guidance](references/report.md).
