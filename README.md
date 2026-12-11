<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · Know whether your Agent Harness change actually helped

English | [中文](README.zh-CN.md)

> After a model upgrade, which rules in your project still matter? After simplifying a Skill or editing `AGENTS.md`, did your agent actually get better—or quietly break an existing workflow?

**Wombat** runs inside your coding agent to evaluate, simplify, and evolve your workspace's **Agent Harness**—the instructions, Skills, Hooks, scripts, and settings your agent relies on. Turn task issues, human corrections, and manual edits into changes you can verify, review, apply, and undo.

[Get started](#quick-start) · [See an evaluation](#see-it-in-action) · [How it works](#how-it-works)

## Why stop guessing with your Harness

Application code has tests and CI, while the instructions and Skills guiding your agent usually rely on guesswork. Wombat gives you evidence whenever your project, workflow, or model moves forward.

| Question you face | How Wombat answers with evidence |
|---|---|
| **Did simplifying a Skill or instruction actually help?** | Compare your simplified candidate against the baseline on the same task snapshot, host, model, and permissions—checking both target gains and regressions before you adopt it. |
| **After a model upgrade, what should stay or go?** | Bind the target host and new model, rerun representative tasks against fixed acceptance criteria, and use execution evidence to decide which legacy rules to keep, trim, or rewrite. |
| **What changed after editing the project Harness?** | Verify target improvements and preserved behaviors separately, check cross-file references and actual loading, and never rely on an agent's self-report alone. |
| **How do repeated corrections become durable Skills?** | Extract a Skill candidate from a selected task or human correction, verify discovery, triggering, and deliverables in an isolated new session, and apply it only after review. |

## See it in action

Suppose you simplified your project's release Skill and moved to a newer model, and you want to be sure the shorter Skill still enforces installation verification without breaking package builds. Ask directly inside your agent:

> $wombat:wombat Compare my simplified release Skill against the current version on the last release task under the new model. Confirm installation verification runs before delivery and packaging still succeeds.

Wombat freezes the task snapshot, target host and model binding, and acceptance criteria, runs the baseline and candidate in isolated copies, and returns an evidence-backed verdict for review.

```text
Evaluation · release-task (isolated, same snapshot & host binding)
---------------------------------------------------------------------------
Criterion                                 Baseline        Candidate (rev-2)
---------------------------------------------------------------------------
[Improve] Installation check ran          FAIL (omitted)  PASS (exit 0)
[Preserve] Release archive built          PASS            PASS (verified)
[Observe] Skill discovered & triggered    LOADED          LOADED & USED
---------------------------------------------------------------------------
Verdict:  Recommend candidate@rev-2 (target improved, no regression)
Evidence: Static checks passed · 2 independent checks · local traces saved
```

Review the exact diff and apply it only when you approve. If the target file changed after review, Wombat reports a conflict instead of overwriting your edits. Every write returns an undo receipt, and the verified outcome feeds back as a sourced lesson for later tasks.

When an issue is purely structural—such as a broken script reference at `AGENTS.md:3` or a missing Hook target—Wombat skips model trials and resolves it with static rules, a minimal diff, post-apply recheck, and undo.

```diff
-Run `pnpm run verify:installation`.
+Run `pnpm run verify:install`.
```

## How it works

Every entry point—evaluating a simplification, assessing a model upgrade, turning a correction into a Skill, exploring better edits, or checking workspace references—shares one evidence-driven loop.

```text
  Task issue / human correction / manual edit / config drift
                              |
                              v
                 [ Versioned candidate revision ]
                              |
             +----------------+----------------+
             v                                 v
   Static rule checks                 Isolated evaluation
   config, references, hooks          same snapshot, host & model
             +----------------+----------------+
                              v
            [ Review exact diff -> Apply or Undo ]
                              |
                              v
     [ Verify loading & feed sourced lessons into next tasks ]
```

- **Candidate before evaluation.** Every rule repair, agent proposal, or hand-edited simplification carries a fixed revision. Changing the candidate creates a new revision so old evidence never carries over blindly.
- **Evidence matches the claim.** Static rules verify files and references, host observations verify actual loading and triggering, and controlled trials verify task behavior. When evidence is missing, Wombat reports it as unconfirmed.
- **Isolated runs, reviewable writes, safe undo.** Checks stay read-only and trials run in isolated copies. Workspace writes happen only after you confirm the exact diff, check file preconditions, and return an undo receipt.
- **Lessons compound across tasks (Harness RSI).** Accepted changes, rejected candidates, and user conventions are stored with applicability, evidence references, and counterexamples to guide future checks, proposals, and acceptance criteria.

## Four ways to enter

Start directly from the problem in front of you. Each workflow runs independently and shares the same candidate review, write, and undo path.

| Entry point | Ask your agent | What you get |
|---|---|---|
| **Evaluate an edit or simplification** | "Compare my trimmed Skill against the baseline on the release task." | Matched baseline vs. candidate comparison, independent improvement and regression verdicts, reviewable diff, and undo receipt. |
| **Assess a model upgrade** | "Rerun our core task on the new model to see which rules are now redundant." | Execution evidence bound to the target model, regression checks on preserved behavior, and safe cleanup candidates. |
| **Turn experience into a Skill** | "Turn the release flow and my correction into a reusable Skill." | Deduplicated Skill candidate with provenance, isolated new-session verification of discovery, triggering, and deliverables, and safe write. |
| **Check workspace configuration** | "Check instructions, Skills, Hooks, and workflow scripts for broken references." | Zero-model static check across Codex, Claude Code, and DSH configs, low-context JSON summary with local full report, minimal diff, and recheck. |

## Quick start

Install Wombat and its agent plugin with one command.

macOS or Linux

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --plugin
```

Windows PowerShell

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.ps1))) -Plugin
```

Open a new conversation at your repository root and start from what you need right now:

- **Test a simplification or edit:** `$wombat:wombat Compare my simplified AGENTS.md against the current version on our release task and check for regressions.`
- **Check a model upgrade:** `$wombat:wombat Evaluate our current Harness on the new model with our core task and identify rules we can safely trim.`
- **Capture a Skill:** `$wombat:wombat Turn the workflow and correction from this task into a Skill, then verify it loads and triggers in a fresh session.`
- **Run a static check:** `$wombat:wombat Check this workspace for broken references in instructions, Skills, Hooks, and verification commands.`

If the plugin does not appear, run `wombat system doctor --json`. For structured automation and CLI usage, see the [CLI guide](docs/guides/cli.en.md) and [installation guide](docs/guides/installation.en.md).

## Multi-host, local-first, and updates

Wombat brings one workspace improvement flow across coding agent hosts such as Codex, Claude Code, and DSH. Each host reports its observed capabilities and gaps separately, and shared instructions or Skills can be verified per target host.

Wombat runs locally with no background daemon on macOS arm64/x64, Linux glibc arm64/x64, and Windows x64. Task snapshots, execution traces, full reports, lessons, and undo receipts stay on your machine. See [Privacy](docs/reference/privacy.en.md).

Rerun the installation command above to update Wombat and its plugin, keeping any custom version or directory options. See the [installation guide](docs/guides/installation.en.md) for update options and the [plugin guide](docs/guides/plugin.en.md) for workflow details.

## Help, contribution, and license

[Report a problem](https://github.com/YannByte/wombat/issues) · [Security policy](.github/SECURITY.md) · [Build from source and contribute](.github/CONTRIBUTING.md) · [MIT](LICENSE) · [Third-party notices](licenses/THIRD_PARTY_NOTICES.md)
