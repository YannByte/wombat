# Harness² instructions

Follow [Propose, Probe and Compose](../../../docs/decisions/proposed/architecture/2026-12-13-harness-improvement-loop.en.md).

- Own directions, scheduling, pool checkpoints, role prompts and reply validation. Use immutable history and available budget. Request operations through the Improver context.
- Probe without grading by default. Probe the resolved composition again. Nominate only registered attempts for verification. Submit only composition trial outputs for delivery.
- Leave dispatch, eligibility, sealing and stopping to Improvement. Never access models, storage or target files directly.
- Check budget shortfalls, inconclusive evidence and delivery of the exact selected files.
