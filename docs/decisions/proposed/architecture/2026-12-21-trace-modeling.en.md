# Decision Note: Build a traceable Harness execution graph from evidence

[中文](2026-12-21-trace-modeling.md) | English

Status: proposed

## Problem

One test invocation can produce four events in the log. These record the request, command start, command end and tool response. Counting each event as an execution would report three retries. Conversely, merging two calls with identical arguments could hide a real retry. Even after reconstructing a call, exit code zero cannot prove that an artifact exists. Reading a Skill cannot establish which instruction governed the next action.

Behavioral analysis and attribution need the same verifiable execution facts. Developers need to know which file version a test covered, which instruction could have influenced the test entry point and what evidence is missing. Historical sessions and controlled trials expose different evidence. One completeness flag cannot answer all these questions.

## Proposal

Implement trace modeling inside the [Diagnosis plugin](2026-12-21-diagnosis-plugin.en.md). Derive a read-only `ExecutionTrace` for one execution from [execution records and evidence references](2026-12-11-harness-rsi-framework-design.en.md). This view is Wombat's Harness-aware Trace Intermediate Representation (HTIR). [Behavioral analysis and attribution](2026-12-21-diagnosis-analysis.en.md) consume the same view. This decision refines steps, links and anchors in the [diagnosis model](2026-12-21-diagnosis-model.en.md). Keep existing record ownership, plugin dependencies and authorization boundaries.

### 1. Choices informed by HarnessFix

Follow [HarnessFix §III-A and its public implementation](../../REFERENCES.md). In the first release, Diagnosis builds the following views directly from authorized events. Behavioral analysis and attribution share them. No separate trace service is needed.

| Upstream representation | Wombat contents | Use |
|---|---|---|
| `agent_trace_steps` | Group native events by step. Retain requests, responses, roles, execution status, external effects and sources | Trace a step to its evidence |
| `base_graph` | Project event edges onto steps in four families. Retain the original edges for order, data and context, control, and artifact and state | Trace inputs and conditions that influenced execution |
| `outcome_anchors` | Link independent evaluation results and their sources to candidate steps | Start from the outcome and distinguish it from step status |
| `node_facets` | Expose context sources, incoming and outgoing control links, artifact state, candidate layers and evidence references per step | Inspect local evidence without repeatedly passing entire logs |
| Implementation anchors in the paper | Locate the version and position of the instruction, template, tool or controller behind a step or link | Verify the mechanism and possible edit scope |

### 2. Input boundaries and object identity

A build covers one execution from one Agent source in a verified workspace. Inputs include an execution reference, scoped event projections, source and parser versions, available historical asset evidence, coverage declarations and known gaps. Identify sessions, turns, tasks and executions separately. A conversation can contain several tasks and one task can span multiple executions. Do not interchange call, turn and distinct task counts.

Agent plugins interpret native fields and identifier scopes. Workspace verifies project, authorization and source boundaries for real tasks. The entry point supplies controlled trial evidence verified by Evaluation. Use only materials supplied by their owner. Diagnosis cannot search Agent directories, query another plugin's tables or rerun recorded commands. Keep the boundaries of selected excerpts. Never extend the read on either side. Bulk discovery keeps independently completed tasks in an ongoing session and excludes active turns, ambiguous task boundaries or ownership, and Wombat trials. Bulk reads require no Task import per record.

The source owns the `ExecutionRecord`. The derived `ExecutionTrace` groups steps, links, effects, anchors and gaps for this build. Reuse the source’s `EvidenceRef` for evidence. References grant no access.

Prefer native execution, thread and step identifiers. If step IDs are unreliable, use native call correlations. Without call IDs, locate fragments by position within the frozen input. Display order, timestamps and command text cannot identify an action. Step references pin the source, excerpt, asset versions, parser and modeling version.

Replaying the same snapshot must reproduce references, links and stable display order. Late events or revisions to sources or rules produce new views. Linking across versions requires evidence of shared source identity. When identity is uncertain, preserve differences between observations and avoid counting the versions as two distinct tasks.

### 3. Agent adapters and coverage declarations

The existing [TaskSource](../../../../plugins/workspace/src/ports/task-source.ts) resolves explicitly selected tasks. The [shared reader](../../../../packages/agent-support/src/task-source.ts) returns `NATIVE_COVERAGE_UNCONFIRMED`. Carry this gap into trace modeling. Access to selected excerpts cannot prove complete history, task termination or event coverage. Treat the following as design inputs and verify each Agent separately.

**Diagnosis input.** The existing reader splits turns at user messages. `#turn` selects an excerpt only. For a time window, the Agent adapter projects authorized native events from the verified project. Retain session, task, execution, turn, time and source locations. Establish boundaries with native task IDs or matching start and end events. An intervening user message alone cannot split a task. Text similarity cannot join independent tasks. Keep turn-only excerpts out of window counts when completion or end time is uncertain.

| Source | Available correlation signals | Limits and handling |
|---|---|---|
| [Codex](../../../../plugins/agents/codex/src/source.ts) | Stream project `.jsonl` and `.jsonl.zst` files from `sessions` and `archived_sessions`. Count expanded bytes. Bound turns by `task_started` and `task_complete` or `turn_aborted`. Read [completed items](../../../../plugins/agents/codex/src/completed-items.ts) by thread, turn and item ID. Investigate continuations separately and count the root task once | Use the command, working directory, status, exit and duration recorded on `CommandExecution`. Leave conflicting results unknown. Wrappers, polls and printed historical logs cannot add or replace a result. Check file changes, tool responses and final answers separately. None alone proves acceptance |
| [Claude Code](../../../../plugins/agents/claude-code/src/source.ts) | Message IDs and references between tool calls and results in content blocks | Link results in user messages to the call. The current projection omits compact summaries, side chains and private reasoning. It cannot establish compression loss or task completion |
| [DSH](../../../../plugins/agents/dsh/src/source.ts) | Continuous sequence, `turn/start` and call identifiers | Reject broken sequences under the source contract. The next turn does not prove that the preceding task finished. Without a terminal state analyze selected excerpts only |
| [Antigravity](../../../../plugins/agents/antigravity/src/source.ts) | `stepIdx`, status updates, tool data and `result` | Count updates to one step once. Verify session, workspace and end record. An index alone cannot pair a call with a result |
| [Controlled trials](../../../../plugins/evaluation/src/services/task-files.ts) | Archived invocation IDs, command digests, instruction sources, component runs, versions and acceptance references | Public events form an index. Request authorized details from the owner. Trials add no real historical tasks |

Project only authorized fields. Keep source locations, event kind, action phase, available thread and invocation IDs, native order, clock domain, targets and limited results. Omit private reasoning, credentials and unrelated outputs. Never synthesize missing model requests, call IDs or end times to fit a common format.

**Evidence gaps.** Without the actual request, keep call facts and leave model visibility unknown. Without historical asset versions, do not select edit locations. Without independent evaluation, separate self-reported completion from task success. Deduplicate native references, merge channels for the same call and retain separate retries of the same command.

### 4. Reconstruct TraceStep from events

**Granularity.** Follow `step_id` grouping in `htir.py`. Group model requests, tool calls, responses and state changes under the same reliable native step. Preserve individual events and call IDs. A single step issuing three calls still has three separately verifiable outcomes. Without native boundaries, use each recoverable model call, tool action or submission as a step. Do not merge adjacent events on proximity alone.

1. **Partition.** Group events by execution, thread or branch and native ID scope. For a subagent with its own execution identity, retain only the scheduling step and authorized external reference. Prohibit cross-execution links. Report missing parents.
2. **Match.** Within a partition, collect requests, starts, progress, results and terminations by native identity. Allow out-of-order delivery. Preserve all source locations when merging channels for the same action. Keep separate child actions when one request launches multiple executions.
3. **Deduplicate.** Process a replayed event once. Distinct call IDs still represent distinct calls with identical arguments. Keep ambiguous fragments when IDs are reused without reliable boundaries. Do not force matches or exact counts.
4. **Handle conflicts.** A request alone has unknown outcome. Retain a result without a request as a fragment. Conflicting terminal records leave the disputed field unknown and preserve both sources. Interruption cannot automatically turn all outstanding actions into failures. Reject corrupt, unauthorized or mismatched sources according to the source contract.
5. **Order.** Use reliable native order and comparable time intervals to establish a partial order. Concurrent steps may remain unordered. Break display ties by stable source location. Display order creates no dependencies.

**Roles and actions.** Reuse upstream roles for task context, model decisions, tool actions, verification and submission. Retain available tools, argument summaries, working directories, target versions and environment. Leave unclear intent unknown. Keep only authorized request and response references and summaries. Exclude private reasoning.

Separate frontend and backend checks in different directories even when commands match. Different suites in one directory cannot establish recovery for each other. For a request to run tests, a switch of package manager for the default test script in the same scope can retain the target. Conflicting directory evidence leaves a gap and cannot establish recovery.

**Status and measurement.** Retain the upstream statuses `recorded`, `observed`, `verified`, `submitted` and `exception`. `verified` only signals a verification event. Use actual results to distinguish success, failure, timeout, blocked, canceled and unknown. Require termination evidence to confirm a terminal status. Record tool transport status separately from the inner command result. Reference model replies, tool acknowledgments and independent acceptance results separately. Compare times only within one clock domain or with a verified conversion. Derive duration from reliable endpoints or native measurements. Never divide turn-level Token usage evenly among steps. Missing usage remains unknown.

### 5. TraceEffect separates actions from outcomes

Use the paper’s distinctions between no observable effect, read-only interaction, artifact change, environment or application state change, mixed effects and unknown effects. A step’s `TraceEffect` records the target, versions before and after, observed scope and supporting evidence. Verify each target separately. Reading one file cannot establish that another stayed unchanged.

| Status | Requirement | Example |
|---|---|---|
| `observed` | A recorded interaction or an attributable state change | A command failed, but an independent diff shows that this call wrote v2 |
| `none` | A known target, interval and effect scope with sufficient evidence to exclude that effect | An authoritative final snapshot shows that the expected artifact is still absent. This establishes absence at the end only |
| `unknown` | Necessary before or after state, coverage or attribution is missing | The tool succeeded without recording target state, or concurrent writes have ambiguous origins |

Equal digests at two observation points establish equality only at those points. A write and rollback may have occurred between them. A verified result covers only the checks and versions actually tested. If the target changes before the result is saved, the earlier pass cannot transfer to the new version.

### 6. TraceLink represents a verifiable relationship

Keep native event relationships and match request context before projecting endpoints onto steps. Group by source step, target step and family. Preserve each original relation, span and basis. Retain within-step relations on events and exclude self-loops and cross-execution edges.

| Family | Condition | Required evidence | Limits |
|---|---|---|---|
| `temporal` order | A precedes B. State whether this concerns starts, finishes or native record order | Sequence in a common ordering domain, time intervals or explicit ordering events | Log order cannot prove B started after A completed |
| `data-and-context-flow` | B’s request copies, summarizes or semantically reuses content from A | Message locations, original spans at both ends, reuse relation and evidence | A match alone cannot establish that the model acted on the content |
| `control-flow` | Use neighboring steps, data links and execution logic to identify a continuation, retry, delegation, validation, completion or termination branch | Triggering logic, condition or status and governing implementation | Failure followed by success cannot prove automatic retry |
| `artifact-state` | Tool invocations and results, state changes, artifact or test dependencies | Call correlation or affected object, observed version and verification scope | A shared path cannot establish that the same version was read or tested |

The first release retains direct evidence (`observed`) and inferred candidates (`inferred`). Attribution can inspect both. Label candidates with the method, evidence and uncertainty. Adjacency, unknown relations and repeated matches cannot establish control dependencies.

**Request context matching.** Use the source priority in `_infer_request_context_edges`. Use summaries for task and context events. For model output try response summary, event summary and response message. For tool results try summary then observation. Take the first eligible field. Upstream concatenation can create false matches across fields. Search actual request context, request message and request summary separately. Retain the matched field and original position. Matches in summaries are leads only.

1. Collapse whitespace, trim and limit each field to 8,000 characters. Lowercase and normalize whitespace for matching. Preserve locations in the original text. Skip sources under 40 characters. For sources longer than 240 characters take the first 240. If that prefix has spaces, drop the last space and everything after it.
2. Search earlier sources in reverse order. Require the entire probe to occur within one target field. Skip existing `context-dependency` edges for the event pair. Add the six most recent new sources at most per request, counting each source once across fields. Return matches in original order. Shared templates cannot prove provenance.
3. The paper also examines summaries, semantic reuse and omissions. A selected model can propose links from messages and the historical assembly logic. Cite both spans and evidence of the transformation. For omissions, inspect the expected input, actual request and filtering or compression logic. Record gaps without fabricating a link when the target span is absent. A missing request or a failed match alone cannot establish information loss.

### 7. ImplementationAnchor connects behavior to assets

An `ImplementationAnchor` records an artifact reference, its role and evidence. Use tool names, templates, adapter calls, validators and controller events to locate historical versions and positions. Follow data flow to identify input construction and control flow to locate branch decisions. One link can involve multiple components. Keep unverifiable external implementations as leads only.

A declaration establishes configuration. Discovery establishes that the Agent found an asset. Loading establishes that a version entered the execution environment. Use requires action-specific evidence. Never upgrade one of these claims without additional evidence. If only the current path matches or the historical version is uncertain, retain a lead and a gap without creating a confirmed historical anchor. An anchor grants no repair authority and cannot establish responsibility on its own.

### 8. Trace outcomes back to steps

Use independent reports, test results or state snapshots as outcome anchors. Prefer links to the verified version and step. Following the upstream `base_graph`, up to four of the most recent distinct steps from the final eight events can also serve as search candidates. Keep anchor links separate from the four step link families. They do not assign responsibility.

Use `node_facets` to inspect the request and context sources, incoming and outgoing control edges and status, artifact and state changes, and [candidate ETCLOVG responsibilities](2026-12-21-etclovg.en.md) from components and events. Cite the source for each. Attribution checks anchors and counterexamples before assigning responsibility.

Keep the relevant source scope and gaps in `TraceCoverage`. Exclude ambiguous task boundaries from distinct task counts. For incomplete calls, results, reads, artifacts, instructions or requests, report observable facts only. Establish absence only with coverage of the relevant interval, equivalent actions and branches. Distinguish unsupported evidence, truncated logs and verified absence. Reject unauthorized requests.

Keep the original request, command arguments and subsequent corrections. List known actions, constraints and gaps separately. For a required command, cite the complete execution boundary to establish omission. Never invent a failed step. Completion of a Codex turn alone cannot establish full request coverage. A missing result leaves the invocation outcome unknown.

For example, a matched npm lifecycle record can establish that a specific version of `scripts.test` ran a placeholder and exited before starting the suite. The invocation occurred. An exit code alone cannot establish that effect. A current script can guide a new check but cannot identify the historical implementation.

### 9. Build and query boundaries

Build once inside Diagnosis and query by step and endpoint. Check source boundaries, step references, links and anchors before publication. Track visited steps and report unexplored scope on cycles, truncation or resource limits. The first release requires no Runtime changes, external graph store or model calls for local reconstruction.

Respect cancellation, deadlines and resource limits. Report truncation and gaps. Never mark an interrupted view complete. Queries return saved results and references only.

Sources own the original records. Provide original requests, receipts and evidence by step. Recheck sources before rebuilding. Never use current files to explain historical executions.

### 10. Worked example

This synthetic execution has two calls with the same verified test objective. Native sequence and invocation records establish the order of actions and working directories. Only one valid test entry point was required. Context assembly records are incomplete. `S1` through `S4` are display labels only.

| Source evidence | Reconstructed result | Supported conclusion |
|---|---|---|
| Read record points to a specific span of Skill v4 | S1 read, with evidence of reading v4 | The read occurred. It does not prove the Skill directed the next command |
| Request, start, exit and response for call c1 at the root, exit code 1 | S2 one failed verification | Four events describe one action. Retain all four locations |
| Call c2 in `app/`, exit code 0, with an independent report bound to source v7 | S3 one passing verification of v7 | The working directories differ. A detour is observable. Automatic retry is unproven |
| Final answer claims tests passed without referencing the result | S4 submission | Order is visible. Inclusion of the report in the submission request is unproven |

The view contains four steps. S2 demonstrably precedes S3. Adding a control dependency requires an explicit failure branch record. An incoming artifact link for S3 requires evidence that another step in the same execution actually produced v7. If the source changes to v8 before release, S3 still covers only v7. Downstream analysis can show a behavior signal while leaving the root cause unknown in the absence of evidence of versioned instruction use.

Consider a fuller record of this execution. An independent model request between S1 and S2 that matches the v4 excerpt adds a model step and a candidate data link. Inspect the historical template, tool arguments and control records to determine how the wrong directory reached execution. Keep the original four-step view intact.

## Alternatives considered

Letting each analysis module read native logs would speed up initial support for one Agent but duplicate correlation and coverage rules. Attribution could not easily reuse step identities. Reusing live session events for all historical records would simplify types but conflate the guarantees of excerpts, concurrent events and controlled trials. A model that fills all relationships from full logs would increase cost and mix observation with conjecture. A derived view requires version, reference and gap management. It leaves some conclusions unknown, keeps judgments reviewable and supports a model-free baseline.

## Acceptance criteria

1. Rebuild the worked example while varying event delivery order and preserving native locations and sequence. Verify four steps and stable sources, statuses, versions and links. Replaying one event adds no step. Running the same command in a new step adds one step. An additional call within the same step only increases the call count.
2. Interleave three concurrent calls. Include reused IDs, missing results, conflicting terminal states, orphan responses and asynchronous launch acknowledgments. Match only unambiguous actions. Concurrency must not invent control links. Missing responses cannot count as failures.
3. Test a failed command with a changed file, success with an absent final artifact, success with unknown state, write followed by rollback and concurrent writes. Verify independent effect scope, attribution and action status. A check of v7 cannot cover v8.
4. Run synthetic inputs against upstream `htir.py`. Compare multiple calls in one step, four edge families, outcome candidates and the four evidence facets per step. Check implementation anchor versions and evidence. Reject cross-execution references and report cycles and limits during backtracking.
5. Test all four adapters with synthetic records and sealed trials. Include mid-task instructions, duplicate channels, results in user messages, sequence gaps, repeated step updates, absent requests and truncated summaries. Verify task boundaries, call pairing and visible fields per Agent against authorized real records. Synthetic tests alone do not establish support.
6. Test 39, 40, 240 and 241 characters, whitespace, case, existing links and seven sources. Split a probe between the end of the request and start of the summary. Expect no edge. A complete match in the request yields one candidate. Replay fixed model responses for paraphrase, summary and omission. Measure precision and recall for text and semantic candidates separately. Count usage once per turn.
7. Exercise selected excerpts, active turns, other workspaces, changed sources, expired references, unauthorized access, cancellation and limits. Preserve existing reports. Reruns cannot double-count tasks. Evidence text must match the source.
8. With no model or writable session, use the same view to verify the deviation in the example and trace the relevant steps. Retain supported behavior when links are insufficient. Never automatically select an asset for modification, apply a fix or execute a recorded command.
