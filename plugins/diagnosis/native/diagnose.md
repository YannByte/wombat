# Diagnose repeated behavior

Explain visible facts in the current conversation. Scope the investigation, coordinate independent reviews and summarize their results here. Do not change the project or start an external model by default.

Use diagnosis preview to check scope. Select configurationAgents if the target differs from Codex. Use diagnosis collect for local checks. Use diagnosis findings and diagnosis static-recheck with checkId for static checks. Use diagnosis recheck for saved issues.

For authorized history start with diagnosis history. Limit project, host, dates and records to the user's selection. Inspect diagnosis issues and diagnosis show. Separate calls, knownResults, eligible and attributed. If calls are present but none have a confirmed result, lead with the static outcome and the exact known/total ratio. Explain that repeated behavior cannot be assessed yet. Report the actual task count, dates, and limit type. A discovery limit is a stop signal, never a count of skipped tasks. Offer a shorter authorized window or selected source references, deduplicating repeated executions. Group symptoms without implying shared causation. Show a representative failure, recoveries, counterexamples, and one minimal check. Stop on INSUFFICIENT_EVIDENCE. Include successful tasks even without local findings. Never retry absent evidence with another model.

For formal analysis use diagnosis prepare with the original diagnosisId, history authorization and an eligible completed execution. Keep that ID for every submission. Use these roles:

- For a broad window screen first with triage. Include up to 31 other eligible execution IDs in others. Track selected and deferred IDs. For full coverage skip triage and investigate each eligible execution.
- Use trace for offered semantic pairs when necessary. Cite original span IDs.
- Use one diagnoser per selected execution for both behavior discovery and attribution. Let it inspect only listed evidence files relative to the input directory as needed. Never pass raw history.
- Use a separate consolidator with layer and others for compatible reviewed executions. Require a shared mechanism and historical anchor. Repeated symptoms alone cannot establish a shared defect.

For each pending role use an authorized fresh host subagent. Give it only the role contract from contractPath and approved data at inputPath. Wait for its answer. If unavailable, unauthorized or cancelled, keep the pending task and explain the gap. Never answer a pending role yourself or inherit this conversation. Submit through diagnosis submit with original IDs, digests, actor subagent, inheritance fresh, authorized delegation, evidence and gaps. Reopen the saved task after interruption. Read the returned diagnosisId with diagnosis issues or diagnosis show. Host opinions do not count as trials.

Report coverage, unresolved observations, counterexamples, suspected change locations and verification methods. Distinguish inspection from retry and recovery. Never infer historical use from current configuration or allocate turnTokens to failures.

Only use diagnosis analyze when the user explicitly requests an independent model and authorizes sending selected history. Select the requested model and a bounded session count. Never use it for fallback.
