# Decision Note: choose Native distribution by host

[中文](2026-12-22-native-distribution.md) | English

Status: proposed

## Problem

Users want to find and install Wombat in Codex and use it in the same conversation. A standalone Skill provides workflow guidance but cannot establish the installation state of the entire product. When the user CLI managed host marketplaces, a broken unrelated source could block CLI updates. How can Wombat use host distribution and preserve independent installation?

## Proposal

[Host Native](2026-12-22-host-native.en.md) is an interaction mode. A host plugin packages and distributes product capabilities. A Skill guides the current Agent through intent recognition, guide selection and collaboration. Keep the execution boundaries and five principles for [separate CLIs](2026-12-22-native-cli.en.md).

This proposal supersedes the blanket exclusion of host plugins and the requirement to install one standalone Skill everywhere in [CLI-only delivery](2026-12-17-cli-only.en.md) and [official Skill delivery](2026-12-22-agent-skill-delivery.en.md). Keep guidance ownership, version checks, user file protection and isolation. The user CLI installs, updates and runs independently. It never registers, refreshes or repairs host marketplaces.

### Host adaptation

- Prefer one Wombat Plugin for Codex. Its manifest identifies the product. Package the Skill and scenario guides for on-demand reading. See the [official plugin specifications](../../REFERENCES.md). The first version uses no MCP and registers no Hooks by default. Before adding a Hook, specify its purpose, execution environment and user authorization.
- Evaluate other hosts by product and version. For hosts with plugin support, verify discovery, installation, updates and removal. Distribute a standalone Skill for hosts with only Skill support. Avoid duplicate official entry points on the same host. Preserve custom content with conflicting names and report the conflict.
- The [Agent plugin](2026-12-13-cordis-host-plugins.en.md) owns the host manifest, package layout, discovery rules, installation targets and collaboration differences. The Native interface assembles [static guides](2026-12-22-skill-references.en.md) from business plugins and calls `wombat-native` on demand. Packaging grants no extra context, delegation, history or write permissions. Host plugins and internal Wombat Cordis plugins have separate lifecycles.

### Installation and availability

The [product goal](../product/2026-11-20-harness-improvement.en.md#entry-points) is one Native installation for the selected host without installing `wombat`. The host controls plugin installation and activation. [Maintenance](2026-12-22-maintenance-plugin.en.md) handles only Wombat-managed files and checks compatibility using origins, digests, receipts and interface versions. Only one owner can modify each component.

Verify delivery, trusted lookup, execution permissions, version negotiation and recovery of `wombat-native` by host, version and platform. Test bundled and separately managed distribution in real installations before promising a single installation. Report the host entry and executable status separately. An installed Plugin proves neither Skill loading nor executable availability. If the program is absent or incompatible, retain conversation capabilities and existing evidence. Stop dependent steps and explain recovery. Never install missing components, switch interfaces or start models automatically.

### Entry count

One `wombat` Skill is the experimental baseline. Use [conversation activation experiments](../product/2026-11-20-harness-improvement.en.md#conversation-and-handoff) to decide whether to add scenario Skills. Vary only the entry structure. Keep methods, permissions and evidence requirements fixed. Report hosts that expose only names and locations separately. Retain the baseline when evidence is insufficient.

## Alternatives considered

- Distribute only standalone Skills. This simplifies delivery but leaves host product discovery and management unused.
- Let the user CLI install and maintain all host plugins. Centralizing these operations exposes the user CLI to marketplace and cache failures again.
- Adapt distribution to each host. This preserves shared workflows and business capabilities at the cost of separate host version, platform and compatibility checks.

## Acceptance criteria

1. In a supported Codex environment without the user CLI, start with plugin selection. Verify discovery, installation, activation, Skill loading, executable lookup and a synthetic diagnosis. Missing evidence at any step prevents an end-to-end pass.
2. Test a disabled Plugin, a conflicting Skill name, a missing executable, denied execution, incompatible versions and an interrupted update. Distinguish causes and recovery. Preserve user content and the standalone CLI. Remove only components owned by each installer.
3. Exercise the same conversation and operations on a Skill-only host. Check authorization, isolation and instruction versions for both packages. The independent CLI must install, update and run with the host marketplace unavailable.
4. Run positive and negative conversation cases for single and multiple entries. Record duplicate activations and routing errors. Require observed loading and task results for their respective conclusions.
