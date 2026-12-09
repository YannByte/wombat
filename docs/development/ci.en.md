# CI execution and build reuse

[中文](ci.md) | English

Main push runs never cancel one another. Consecutive runs for the same PR cancel older work. Only confirmed prose-only PR changes skip the heavy matrix; product instructions, Skill resources, generated schemas and license inventories still run it. The lightweight final check named `CI` always resolves and fails when a required stage fails, is cancelled or is unexpectedly skipped. Use this stable check for branch protection. Main and explicit full dispatches always run all checks, including documentation-only main commits, so release-source verification remains unchanged.

Ubuntu runs repository rules. macOS and Windows also run source-tool tests. Five targets run assembled CLI tests and installation acceptance. Archive assembly uses the verified Linux CLI, each target’s Node.js runtime, and its license notices.

The Node setup action caches the pnpm store. Build reuse verifies source identity, revision, runtime platform, and artifact hashes. Contract checks read TypeScript definitions directly. Use `corepack pnpm ci:timings -- --output-dir /tmp/wombat-ci --label before --logs` to distinguish queue, preparation, and verification time.
