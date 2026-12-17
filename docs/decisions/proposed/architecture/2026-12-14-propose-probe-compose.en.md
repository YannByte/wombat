# Decision note: Orchestrate Propose, Probe and Compose directly

[中文](2026-12-14-propose-probe-compose.md) | English

Status: proposed

## Problem

The earlier design used three generic nodes for proposals, execution and evaluation. Treating composition as a proposal hid its dependency on the full batch of trial evidence. Each candidate and composition trial crossed two nodes. Recovery had to infer which decision each execution served.

## Proposal

This decision replaces the generic nodes in the [improvement loop](2026-12-13-harness-improvement-loop.en.md) and the shared proposal and composition contract in [plugin responsibilities](2026-12-13-plugin-responsibilities.en.md). Remove the common node interface, generic inputs and outputs, and node scheduler. Under the subsequent [minimal contract](2026-12-14-improvement-contract.en.md), the Harness² method owns direct orchestration. It calls Proposer and Composer and requests Evaluation trials through a restricted interface. Each contract specifies its evidence and outputs.

Wombat focuses on improving the workspace Harness. Core plugins define the capabilities they need and orchestrate domain operations. Capability plugins supply implementations. Cordis manages assembly and lifetimes. Retain role views, evidence references, budgets and checkpoints. Keep the [division between exploration and independent evaluation](2026-12-14-exploration-and-final-verification.en.md).

## Alternatives considered

A common node interface would allow shared scheduling code. It would also require extra rules to distinguish proposals from compositions and split a trial across two nodes. Direct domain contracts require explicit changes to the method implementation for new operations. They make dependencies and recovery points clear.

## Acceptance criteria

Trace proposals, candidate trials, composition decisions and composition trials directly through the calls in one step. Replacing a strategy or role implementation requires no node registration. Verify execution counts, isolation and recovery against the [improvement loop criteria](2026-12-13-harness-improvement-loop.en.md).
