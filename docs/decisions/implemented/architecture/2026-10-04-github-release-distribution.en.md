# Decision: self-contained GitHub Release archives and atomic updates

[中文](2026-10-04-github-release-distribution.md) | English

Status: implemented

## Problem

Wombat users need one-command installation and in-product updates without installing Node/npm first. The prior npm platform-package design still required Node 22+ and coordinated one main version with five platform prereleases. No public release exists, so there are no npm users to migrate.

## Decision

GitHub Releases is the only distribution channel. Starting with `v1.0.0-alpha.5`, Wombat publishes only macOS arm64 and x64 archives. Focusing on Macs reduces the number of build and installation combinations per release. Earlier releases remain available for Linux and Windows. Each archive includes the [CLI](../../proposed/architecture/2026-12-17-cli-only.en.md), the matching Node.js runtime and notices. `release-set.json` and `SHA256SUMS` record the version, source commit, target, size and hashes. `install.sh` selects and verifies the archive before installation.

Installations use separate version directories and `current.txt`. `wombat system update` reads release metadata from the fixed GitHub repository, limits download size, compares the manifest and checksums, and rejects absolute paths, parent traversal and links. It switches the pointer only after the new version is ready. The updater rejects source builds and manually extracted copies without a managed pointer.

Following Mole’s approach to release matrices, checksums and provenance, CI tests on Apple Silicon and Intel Macs and exports each runtime and its notices. After assembly, both architectures install their respective archives. The tag workflow checks the version and commit, reuses the verified archives, generates provenance and publishes the release.

This decision supersedes the former all-core npm package and subsequent platform packages; their notes are consolidated here. Retain exact target selection and version, source-commit, target, hash, and license verification. Missing, corrupt, mismatched, or unlicensed artifacts fail rather than falling back to another architecture. The [release Skill](../../../../.agents/skills/wombat-release/SKILL.md) alone owns current operating instructions; the [installation guide](../../../guides/installation.en.md) owns user actions.

## Alternatives considered

Keeping npm platform packages reduces each archive's size but requires users to prepare Node/npm and coordinates six versions. An installer without an in-product updater makes repeated installation the only update path and cannot safely replace occupied files on Windows. Overwriting one directory is simpler but an interrupted update can damage the current version and provides no reliable previous directory.

## Consequences and verification

User downloads are larger because every platform archive bundles an uncompressed Node runtime of about 145 MB; the macOS arm64 development candidate compresses to about 48.5 MiB. Users need no Node/npm, and the runtime matches the verified environment. The installation briefly keeps the selected and previously running versions, using more disk; later updates remove older managed directories.

Acceptance covers clean installation on both architectures, direct execution with an empty PATH, public downloads, update checks and version switching. Results from older releases or other systems cannot establish current support.

The all-core npm package traded redundant downloads of every target core for one installation entry. Platform npm dependencies reduced downloads but introduced exact coordination between the main and native package versions. That design was informed by the Codex package and packaging script, with an independent implementation. Bundling Node was previously deferred because of runtime size and update maintenance; this decision accepts those costs to remove the runtime prerequisite. Artifact integrity, clean installation, and target-system acceptance remain gates; cross-compilation does not establish them.
