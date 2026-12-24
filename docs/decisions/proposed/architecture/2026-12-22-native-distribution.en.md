# Decision Note: One installation package and an optional Skill

[中文](2026-12-22-native-distribution.md) | English

Status: proposed

## Problem

Users want to find and install Wombat in Codex and use it in the same conversation. A standalone Skill provides workflow guidance but cannot establish the installation state of the entire product. When the user CLI managed host marketplaces, a broken unrelated source could block CLI updates. How can Wombat use host distribution and preserve independent installation?

## Proposal

The [single CLI decision](../product/2026-12-24-single-cli.en.md) ends separate Native distribution. Installation ownership and user file protections remain.

Ship one CLI archive per platform with an optional `skills/wombat/SKILL.md`. Users may copy it into a host Skill directory. Installation, upgrades and checks leave marketplaces and host-managed files alone. Verify installation, loading and task completion separately.

## Alternatives considered

Separate host packaging and command protocols add version and recovery work. Embedding business rules in the Skill duplicates validation policy.

## Acceptance criteria

Check archive contents, first installation and updates. Run the CLI before and after removing the Skill. Preserve visible facts and drafts when the CLI is unavailable. Keep prior records, receipts and user files.
