/* Generated from TypeScript contracts. Run pnpm contracts:generate. */

export type Response =
  | CheckResult
  | ChangeResult
  | SkillEvaluation
  | EvaluationResult
  | ExplorationResult
  | ReflectionResult
  | LessonResult
  | CaseResult
  | SuiteResult
  | ReportResult
  | AgentStepResult;

export interface CheckResult {
  outputVersion: 2;
  kind: "check";
  checkId: string;
  project: string;
  cwd: string;
  /**
   * @maxItems 3
   */
  configurationHosts: ("codex" | "claude-code" | "dsh")[];
  hostVersions: {
    codex?: string;
    "claude-code"?: string;
    dsh?: string;
  };
  /**
   * @maxItems 3
   */
  capabilities: {
    host: "codex" | "claude-code" | "dsh";
    discovery: boolean;
    loadObservation: boolean;
    isolatedExecution: boolean;
  }[];
  coverage?: {
    skillRoots: {
      host: "codex" | "claude-code" | "dsh";
      path: string;
      origin: "host" | "source";
      status: "scanned" | "absent" | "partial" | "unconfirmed";
    }[];
    readFiles: string[];
    documents: string[];
    excluded: {
      path: string;
      reason: string;
    }[];
    /**
     * @maxItems 16
     */
    limits: string[];
  };
  findings: Finding[];
  truncated: boolean;
  previousCheckId?: string;
  changes?: {
    new: number;
    resolved: number;
    removed: number;
    open: number;
    unmatched: number;
  };
  summary?: {
    reportPath: string;
    totals: {
      pass: number;
      issue: number;
      unconfirmed: number;
      not_applicable: number;
    };
    matched: number;
    returned: number;
    coverage: {
      skillRoots: number;
      readFiles: number;
      documents: number;
      excluded: number;
    };
  };
}
export interface Finding {
  id: string;
  subject: string;
  rule: string;
  revision: string;
  host: "codex" | "claude-code" | "dsh";
  hostVersion?: string;
  cwd: string;
  status: "pass" | "issue" | "unconfirmed" | "not_applicable";
  effect: "defect" | "advice" | "policy";
  severity: "info" | "warning" | "error";
  maturity: "static" | "documented" | "observed";
  scope: "workspace" | "task";
  message: string;
  /**
   * @maxItems 12
   */
  evidence: Evidence[];
  changeId?: string;
  approval?: boolean;
  causedBy?: string;
  evidenceOmitted?: number;
  previousStatus?: "pass" | "issue" | "unconfirmed" | "not_applicable";
  correspondence?: "matched" | "removed" | "new" | "unmatched" | "revision_changed" | "scope_changed";
}
export interface Evidence {
  source: string;
  basis: "static" | "host_observation" | "execution";
  fingerprint?: string;
  detail: string;
  line?: number;
  column?: number;
}
export interface ChangeResult {
  outputVersion: 3;
  kind: "change";
  changeId: string;
  revision: string;
  activeRevision: string;
  activationVersion: number;
  project: string;
  path: string;
  origin: "check" | "skill" | "exploration";
  goal: string;
  /**
   * @maxItems 2
   */
  parents?: {
    changeId: string;
    revision: string;
  }[];
  /**
   * @maxItems 8
   */
  lessonUses?: LessonUse[];
  verification?: {
    evaluationId: string;
    runId: string;
    trialId: string;
  };
  beforeHash: string | null;
  afterHash: string;
  diff: string;
  checkEvidence?: {
    checkId: string;
    findingId: string;
  };
  status: "proposed" | "applied" | "undone";
  receiptId?: string;
}
export interface LessonUse {
  lessonId: string;
  revision: string;
  basis: "convention" | "observation" | "holdout";
  effect: "criterion" | "component" | "practice";
  criterionId?: string;
  sha256?: string;
}
export interface SkillEvaluation {
  project?: string;
  /**
   * @maxItems 4
   */
  stats?: {
    split: "development" | "holdout";
    side: "baseline" | "candidate";
    hits: number;
    misses: number;
    falseTriggers: number;
    correctNegatives: number;
    explicitLoads: number;
    unconfirmed: number;
  }[];
  completed?: boolean;
  kind: "skill_evaluation";
  evaluationId: string;
  changeId: string;
  revision: string;
  host: "codex" | "claude-code" | "dsh";
  hostVersion?: string;
  model?: string;
  reportPath: string;
  target: string;
  staticOnly: boolean;
  descriptionOnly: boolean;
  /**
   * @maxItems 32
   */
  inputs: {
    path: string;
    sha256: string;
  }[];
  baseline: SkillDiscoveryResult;
  candidate: SkillDiscoveryResult;
  /**
   * @maxItems 24
   */
  cases: {
    id: string;
    promptSha256: string;
    kind: "positive" | "negative" | "explicit";
    split?: "development" | "holdout";
    baseline: SkillCaseResult;
    candidate: SkillCaseResult;
  }[];
}
export interface SkillDiscoveryResult {
  static: "present" | "absent" | "unconfirmed";
  native: "present" | "absent" | "unconfirmed";
  sha256: string | null;
  /**
   * @maxItems 32
   */
  relatedPaths: string[];
  reason?: string;
}
export interface SkillCaseResult {
  usage?: {
    status: "observed" | "unavailable";
    input?: number;
    cached?: number;
    output?: number;
    reasoning?: number;
    total?: number;
  };
  outcome:
    "correct_trigger" | "correct_non_trigger" | "missed_trigger" | "false_trigger" | "explicit_load" | "unconfirmed";
  evidence: "native_read" | "complete_observation" | "unavailable";
  threadId?: string;
  turnId?: string;
  itemId?: string;
  reason?: string;
}
export interface EvaluationResult {
  kind: "evaluation";
  outputVersion: 1;
  plan: EvaluationPlan;
  run?: EvaluationRun;
}
export interface EvaluationPlan {
  reviewerModel?: string;
  effectiveScope?: "workspace" | "workspace+user";
  /**
   * @maxItems 8
   */
  userFiles?: {
    path: string;
    sha256: string;
  }[];
  fixture?: {
    caseId: string;
    revision: string;
  };
  evaluationId: string;
  changeId?: string;
  revision?: string;
  activationVersion?: number;
  project: string;
  target: string;
  status: "ready" | "blocked";
  capabilityGap?: string;
  createdAt: string;
  mode: "compare" | "candidate" | "baseline";
  baseline?: {
    evaluationId: string;
    runId: string;
    trialId: string;
  };
  exploration?: {
    goal: string;
    preserve: string;
    /**
     * @minItems 1
     * @maxItems 2
     */
    directions: ("invariant" | "domain-specific")[];
    maxRounds: number;
    maxSessions: number;
    timeoutMs: number;
  };
  blind?: {
    path: string;
    /**
     * @minItems 1
     * @maxItems 4
     */
    dimensions: string[];
  };
  taskKey?: string;
  /**
   * @minItems 1
   * @maxItems 4
   */
  lessons?: {
    lessonId: string;
    revision: string;
  }[];
  /**
   * @maxItems 8
   */
  lessonUses?: LessonUse[];
  host: "codex" | "claude-code" | "dsh";
  model: string;
  hostVersion?: string;
  isolation?: string;
  promptSha256: string;
  snapshotSha256: string;
  source?: {
    path: string;
    line?: number;
    sha256: string;
  };
  /**
   * @maxItems 32
   */
  inputs: {
    path: string;
    sha256: string;
    executable: boolean;
  }[];
  /**
   * @minItems 1
   * @maxItems 8
   */
  criteria: (
    | {
        id: string;
        purpose: "improve" | "preserve";
        kind: "command";
        command: string;
      }
    | {
        id: string;
        purpose: "improve" | "preserve";
        kind: "artifact";
        path: string;
        expectedSha256?: string;
      }
    | {
        id: string;
        purpose: "improve" | "preserve";
        kind: "content";
        path: string;
        rubric: string;
      }
  )[];
  trialTimeoutMs: number;
  runTimeoutMs: number;
  maxAttempts: number;
  /**
   * @maxItems 2
   */
  specs: TrialSpec[];
}
export interface TrialSpec {
  specId: string;
  variant: "baseline" | "candidate";
  revision?: string;
}
export interface EvaluationRun {
  usage?: {
    execution: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
    };
    overhead: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
    };
    baseline?: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
    };
    candidate?: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
    };
  };
  runId: string;
  status: "running" | "completed" | "failed" | "cancelled" | "interrupted";
  startedAt: string;
  elapsedMs: number;
  reason?: string;
  recoverable?: boolean;
  /**
   * @maxItems 8
   */
  trials: EvaluationTrial[];
  /**
   * @maxItems 2
   */
  reusedTrialIds: string[];
  /**
   * @maxItems 2
   */
  pendingSpecIds: string[];
  /**
   * @maxItems 8
   */
  comparisons: EvaluationComparison[];
  candidate?: {
    evaluationId: string;
    runId: string;
    trialId: string;
  };
  baseline?: {
    evaluationId: string;
    runId: string;
    trialId: string;
  };
  /**
   * @maxItems 65
   */
  attempts?: {
    attemptId: string;
    usage?: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
    };
    role: "drafter" | "proposer" | "grader" | "comparator" | "composer" | "reflector";
    inputSha256: string;
    status: "accepted" | "rejected";
    reason?: string;
  }[];
  blind?: {
    gap?: string;
    seal?: string;
    /**
     * @maxItems 4
     */
    results: {
      dimension: string;
      preference: "A" | "B" | "tie";
      favored: "baseline" | "candidate" | "tie";
      reason: string;
      quoteA: string;
      quoteB: string;
    }[];
  };
}
export interface EvaluationTrial {
  usage?: {
    status: "observed" | "unavailable";
    input?: number;
    cached?: number;
    output?: number;
    reasoning?: number;
    total?: number;
  };
  trialId: string;
  specId: string;
  previousTrialId?: string;
  status: "running" | "completed" | "failed" | "cancelled" | "interrupted" | "timed_out";
  startedAt: string;
  finishedAt?: string;
  reason?: string;
  threadId?: string;
  turnId?: string;
  /**
   * @maxItems 65
   */
  attempts?: {
    attemptId: string;
    usage?: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
    };
    role: "drafter" | "proposer" | "grader" | "comparator" | "composer" | "reflector";
    inputSha256: string;
    status: "accepted" | "rejected";
    reason?: string;
  }[];
  /**
   * @maxItems 4
   */
  artifacts: EvaluationArtifact[];
  /**
   * @maxItems 8
   */
  criteria: EvaluationCriterionResult[];
}
export interface EvaluationArtifact {
  path: string;
  status: "new" | "changed" | "unchanged" | "missing" | "unreadable";
  partial: boolean;
  sha256?: string;
  bytes?: number;
  storedPath?: string;
}
export interface EvaluationCriterionResult {
  criterionId: string;
  status: "pass" | "fail" | "unconfirmed";
  evidence: "command" | "artifact" | "complete_trace" | "insufficient" | "content";
  quote?: string;
  gap?: string;
  /**
   * @maxItems 12
   */
  itemIds?: string[];
  artifactPath?: string;
  reason: string;
}
export interface EvaluationComparison {
  criterionId: string;
  outcome: "improved" | "baseline_passed" | "preserved" | "regressed" | "criterion_failed" | "unconfirmed";
  candidate: {
    evaluationId: string;
    runId: string;
    trialId: string;
  };
  baseline: {
    evaluationId: string;
    runId: string;
    trialId: string;
  };
}
export interface ExplorationResult {
  kind: "exploration";
  outputVersion: 1;
  baseline: {
    evaluationId: string;
    runId: string;
    trialId: string;
  };
  budget: {
    goal: string;
    preserve: string;
    /**
     * @minItems 1
     * @maxItems 2
     */
    directions: ("invariant" | "domain-specific")[];
    maxRounds: number;
    maxSessions: number;
    timeoutMs: number;
  };
  sessions: number;
  elapsedMs: number;
  status: "running" | "ready" | "stopped";
  reason?: string;
  /**
   * @maxItems 5
   */
  rounds: ExplorationRound[];
  /**
   * @maxItems 15
   */
  recommended: {
    evaluationId: string;
    runId: string;
    trialId: string;
  }[];
}
export interface ExplorationRound {
  requestId: string;
  startFrom?: {
    evaluationId: string;
    runId: string;
    trialId: string;
  };
  reason?: string;
  /**
   * @maxItems 8
   */
  attempts: {
    attemptId: string;
    usage?: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
    };
    role: "drafter" | "proposer" | "grader" | "comparator" | "composer" | "reflector";
    inputSha256: string;
    status: "accepted" | "rejected";
    reason?: string;
  }[];
  /**
   * @maxItems 3
   */
  candidates: {
    changeId: string;
    revision: string;
    direction: "invariant" | "domain-specific" | "combined";
    /**
     * @maxItems 2
     */
    parents: {
      changeId: string;
      revision: string;
    }[];
    hypothesis: string;
    evidence: string;
    scope: string;
    counterexample: string;
    evaluationId?: string;
    verification?: {
      evaluationId: string;
      runId: string;
      trialId: string;
    };
    eligible: boolean;
    reason: string;
  }[];
  /**
   * @maxItems 16
   */
  gaps: string[];
  composition?: {
    choice: "baseline" | "first" | "second" | "combine";
    reason: string;
  };
}
export interface ReflectionResult {
  kind: "reflection";
  outputVersion: 1;
  project: string;
  reflectionId?: string;
  host: "codex" | "claude-code" | "dsh";
  /**
   * @maxItems 14
   */
  alternatives?: Attribution[];
  attribution?: Attribution;
  verification?: {
    evaluationId: string;
    runId: string;
    trialId: string;
  };
  source?: {
    path: string;
    line?: number;
    sha256: string;
  };
  /**
   * @maxItems 2
   */
  attempts: {
    attemptId: string;
    usage?: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
    };
    role: "drafter" | "proposer" | "grader" | "comparator" | "composer" | "reflector";
    inputSha256: string;
    status: "accepted" | "rejected";
    reason?: string;
  }[];
  gap?: string;
  proposal?: {
    observation: string;
    evidence: string;
    hypothesis: string;
    nextTest: string;
    limitation: string;
  };
}
export interface Attribution {
  changeId: string;
  revision: string;
  target: string;
  beforeSha256: string | null;
  afterSha256: string;
  candidate: {
    evaluationId: string;
    runId: string;
    trialId: string;
  };
  baseline?: {
    evaluationId: string;
    runId: string;
    trialId: string;
  };
  /**
   * @maxItems 2
   */
  parents: {
    changeId: string;
    revision: string;
  }[];
  /**
   * @maxItems 64
   */
  components: {
    line: number;
    sha256: string;
    effect: "helpful" | "harmful" | "unchanged" | "unattributed";
  }[];
  /**
   * @maxItems 8
   */
  observations: {
    criterionId: string;
    effect: "helpful" | "harmful" | "unchanged" | "unattributed";
    before?: EvaluationCriterionResult;
    after: EvaluationCriterionResult;
  }[];
  isolated: boolean;
  reason?: string;
  feedback?: string;
}
export interface LessonResult {
  kind: "lesson";
  outputVersion: 1;
  project: string;
  /**
   * @maxItems 16
   */
  lessons: LessonRevision[];
  /**
   * @maxItems 16
   */
  conflicts: string[];
  gap?: string;
  impact?: "none" | "proposal_only" | "improved" | "regressed" | "unconfirmed";
  /**
   * @maxItems 8
   */
  comparisons?: EvaluationComparison[];
}
export interface LessonRevision {
  lessonId: string;
  revision: string;
  previous?: {
    lessonId: string;
    revision: string;
  };
  reflectionId?: string;
  basis: "convention" | "observation" | "holdout";
  project: string;
  target: string;
  host: "codex" | "claude-code" | "dsh";
  taskKey: string;
  topic: string;
  practice: string;
  counterexample: string;
  invalidWhen: string;
  criterion?:
    | {
        id: string;
        purpose: "improve" | "preserve";
        kind: "command";
        command: string;
      }
    | {
        id: string;
        purpose: "improve" | "preserve";
        kind: "artifact";
        path: string;
        expectedSha256?: string;
      }
    | {
        id: string;
        purpose: "improve" | "preserve";
        kind: "content";
        path: string;
        rubric: string;
      };
  /**
   * @maxItems 8
   */
  dependencies: {
    path: string;
    sha256: string;
  }[];
  source?: {
    path: string;
    line?: number;
    sha256: string;
  };
  verification?: {
    evaluationId: string;
    runId: string;
    trialId: string;
  };
  criterionId?: string;
  component?: {
    changeId: string;
    revision: string;
    path: string;
    line: number;
    sha256: string;
  };
  holdout?: {
    control: {
      evaluationId: string;
      runId: string;
      trialId: string;
    };
    treatment: {
      evaluationId: string;
      runId: string;
      trialId: string;
    };
  };
  status: "pending" | "confirmed" | "suspended" | "superseded";
  reason?: string;
}
export interface CaseResult {
  kind: "case";
  project: string;
  workspace?: string;
  /**
   * @maxItems 64
   */
  cases: {
    caseId: string;
    revision: string;
    title: string;
    /**
     * @maxItems 8
     */
    tags: string[];
    caseType: "task" | "skill_trigger";
    target: string;
    status: "active" | "archived";
    health: "ready" | "stale";
    /**
     * @maxItems 36
     */
    stalePaths: string[];
  }[];
  item?: EvaluationCase;
  draft?: {
    target: string;
    title: string;
    caseType: "task" | "skill_trigger";
    /**
     * @maxItems 8
     */
    tags?: string[];
    prompt?: string;
    /**
     * @maxItems 32
     */
    files?: string[];
    /**
     * @minItems 1
     * @maxItems 8
     */
    criteria?: (
      | {
          id: string;
          purpose: "improve" | "preserve";
          kind: "command";
          command: string;
        }
      | {
          id: string;
          purpose: "improve" | "preserve";
          kind: "artifact";
          path: string;
          expectedSha256?: string;
        }
      | {
          id: string;
          purpose: "improve" | "preserve";
          kind: "content";
          path: string;
          rubric: string;
        }
    )[];
    blind?: {
      path: string;
      /**
       * @minItems 1
       * @maxItems 4
       */
      dimensions: string[];
    };
    /**
     * @maxItems 24
     */
    probes?: {
      id: string;
      prompt: string;
      kind: "positive" | "negative" | "explicit";
      split?: "development" | "holdout";
    }[];
    inputMode?: "workspace_ref" | "frozen_fixture";
  };
  /**
   * @maxItems 2
   */
  attempts?: {
    attemptId: string;
    usage?: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
    };
    role: "drafter" | "proposer" | "grader" | "comparator" | "composer" | "reflector";
    inputSha256: string;
    status: "accepted" | "rejected";
    reason?: string;
  }[];
  gap?: string;
  exportPath?: string;
  hint?: string;
}
export interface EvaluationCase {
  project: string;
  caseId: string;
  revision: string;
  title: string;
  /**
   * @maxItems 8
   */
  tags: string[];
  caseType: "task" | "skill_trigger";
  target: string;
  status: "active" | "archived";
  origin: "manual" | "evaluation" | "skill_evaluation" | "correction" | "draft";
  createdAt: string;
  updatedAt: string;
  provenance?: {
    evaluationId?: string;
    source?: {
      path: string;
      line?: number;
    };
  };
  targetExisted: boolean;
  inputMode: "workspace_ref" | "frozen_fixture";
  /**
   * @maxItems 32
   */
  inputs: {
    path: string;
    sha256: string;
    executable: boolean;
    fixtureKey?: string;
  }[];
  prompt?: string;
  /**
   * @minItems 1
   * @maxItems 8
   */
  criteria?: (
    | {
        id: string;
        purpose: "improve" | "preserve";
        kind: "command";
        command: string;
      }
    | {
        id: string;
        purpose: "improve" | "preserve";
        kind: "artifact";
        path: string;
        expectedSha256?: string;
      }
    | {
        id: string;
        purpose: "improve" | "preserve";
        kind: "content";
        path: string;
        rubric: string;
      }
  )[];
  blind?: {
    path: string;
    /**
     * @minItems 1
     * @maxItems 4
     */
    dimensions: string[];
  };
  /**
   * @maxItems 24
   */
  probes?: {
    id: string;
    prompt: string;
    kind: "positive" | "negative" | "explicit";
    split?: "development" | "holdout";
  }[];
}
export interface SuiteResult {
  kind: "suite";
  project: string;
  suiteRunId: string;
  mode: "regression" | "model_upgrade" | "harness_pruning";
  host: "codex" | "claude-code" | "dsh";
  /**
   * @maxItems 2
   */
  models: string[];
  effectiveScope: "workspace" | "workspace+user";
  /**
   * @maxItems 8
   */
  userFiles: {
    path: string;
    sha256: string;
  }[];
  status: "planned" | "running" | "interrupted" | "completed" | "stopped";
  reason?: string;
  /**
   * @maxItems 64
   */
  rows: SuiteRow[];
  estimatedSessions: number;
  maxSessions: number;
  sessions: number;
  timeoutMs: number;
  elapsedMs: number;
  usage?: {
    execution: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
    };
    overhead: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
    };
    baseline?: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
    };
    candidate?: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
    };
  };
  changeId?: string;
  revision?: string;
}
export interface SuiteRow {
  caseId: string;
  revision: string;
  title: string;
  target: string;
  caseType: "task" | "skill_trigger";
  status: "pending" | "running" | "completed" | "failed" | "skipped";
  reason?: string;
  /**
   * @maxItems 36
   */
  stalePaths?: string[];
  scopeSha256: string;
  sessions: number;
  /**
   * @maxItems 2
   */
  trials?: {
    evaluationId: string;
    runId: string;
    trialId: string;
  }[];
  /**
   * @maxItems 2
   */
  skillEvaluationIds?: string[];
  /**
   * @maxItems 4
   */
  stats?: {
    split: "development" | "holdout";
    side: "baseline" | "candidate";
    hits: number;
    misses: number;
    falseTriggers: number;
    correctNegatives: number;
    explicitLoads: number;
    unconfirmed: number;
  }[];
  /**
   * @maxItems 8
   */
  comparisons?: EvaluationComparison[];
  /**
   * @maxItems 8
   */
  criteria?: {
    criterionId: string;
    status: "pass" | "fail" | "unconfirmed";
  }[];
  usage?: {
    execution: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
    };
    overhead: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
    };
    baseline?: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
    };
    candidate?: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
    };
  };
}
export interface ReportResult {
  kind: "report";
  project: string;
  evaluationId?: string;
  runId?: string;
  changeId?: string;
  revision?: string;
  skillEvaluationId?: string;
  suiteRunId?: string;
  baseline?: {
    evaluationId: string;
    runId: string;
    trialId: string;
  };
  reportId: string;
  reportPath?: string;
  createdAt: string;
  gap?: string;
}
export interface AgentStepResult {
  kind: "agent";
  project: string;
  sessionId?: string;
  status: "completed" | "awaiting_approval" | "in_progress";
  reply: string;
  /**
   * @maxItems 10
   */
  steps: string[];
  nodeId?: string;
  /**
   * @maxItems 64
   */
  sessions?: string[];
  continueToken?: string;
  pendingGate?: {
    gateId: string;
    sha256: string;
    action: string;
    parameters: string;
    expiresAt: string;
    preview: string;
  };
  reportPath?: string;
}
