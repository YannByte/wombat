/* Generated from TypeScript contracts. Run pnpm contracts:generate. */

export type Response =
  | ChangeResult
  | LessonResult
  | TaskList
  | TaskResult
  | CaseResult
  | DiagnosisResult
  | CheckResult
  | AssessmentResult
  | SkillEvaluation
  | EvaluationResult
  | SuiteResult
  | ImprovementResult
  | ExplorationResult
  | ReflectionResult
  | AgentList
  | ModelList;
export type AgentId = "codex" | "claude-code" | "dsh" | "antigravity";

export interface ChangeResult {
  executionScopeSha256?: string;
  undoScopeSha256?: string;
  outputVersion: 3;
  kind: "change";
  changeId: string;
  revision: string;
  activeRevision: string;
  activationVersion: number;
  project: string;
  path: string;
  origin: "check" | "skill" | "workspace" | "exploration";
  baseline?: {
    evaluationId: string;
    runId: string;
    trialId: string;
    assessmentId: string;
  };
  goal: string;
  /**
   * @maxItems 100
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
    assessmentId: string;
  };
  beforeHash: string | null;
  afterHash: string;
  diff: string;
  /**
   * @maxItems 131072
   */
  edits?: {
    file: string;
    start: number;
    next: number;
    /**
     * @maxItems 131072
     */
    before: string[];
    /**
     * @maxItems 131072
     */
    after: string[];
  }[];
  checkEvidence?: {
    checkId: string;
    findingId: string;
  };
  status: "proposed" | "applying" | "applied" | "undoing" | "undone";
  receiptId?: string;
  appliedAt?: string;
  /**
   * @maxItems 8
   */
  files: {
    path: string;
    beforeHash: string | null;
    afterHash: string;
    written: boolean;
  }[];
  treeSha256: string;
  /**
   * @maxItems 7
   */
  unverifiedPaths?: string[];
}
export interface LessonUse {
  lessonId: string;
  revision: string;
  basis: "convention" | "observation" | "holdout";
  effect: "criterion" | "component" | "practice";
  criterionId?: string;
  sha256?: string;
}
export interface LessonResult {
  kind: "lesson";
  outputVersion: 1;
  project: string;
  candidateContent?: string;
  /**
   * @maxItems 16
   */
  lessons: LessonRevision[];
  /**
   * @maxItems 64
   */
  catalog?: {
    lessonId: string;
    revision: string;
    topic: string;
    status: string;
    basis: "convention" | "observation" | "holdout";
  }[];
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
  agent: AgentId;
  taskKey: string;
  topic: string;
  practice: string;
  counterexample: string;
  invalidWhen: string;
  criterion?:
    | {
        id: string;
        purpose: "improve" | "preserve";
        mandatory?: boolean;
        kind: "command";
        command: string;
      }
    | {
        id: string;
        purpose: "improve" | "preserve";
        mandatory?: boolean;
        kind: "artifact";
        path: string;
        expectedSha256?: string;
      }
    | {
        id: string;
        purpose: "improve" | "preserve";
        mandatory?: boolean;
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
    assessmentId: string;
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
      assessmentId: string;
    };
    treatment: {
      evaluationId: string;
      runId: string;
      trialId: string;
      assessmentId: string;
    };
  };
  status: "pending" | "confirmed" | "suspended" | "superseded";
  reason?: string;
}
export interface EvaluationComparison {
  mandatory?: boolean;
  criterionId: string;
  outcome: "improved" | "baseline_passed" | "preserved" | "restored" | "regressed" | "criterion_failed" | "unconfirmed";
  candidate: {
    evaluationId: string;
    runId: string;
    trialId: string;
    assessmentId: string;
  };
  baseline: {
    evaluationId: string;
    runId: string;
    trialId: string;
    assessmentId: string;
  };
}
export interface TaskList {
  kind: "tasks";
  project: string;
  /**
   * @maxItems 64
   */
  tasks: {
    taskId: string;
    recordedAt: string;
    title: string;
  }[];
}
export interface TaskResult {
  kind: "task";
  project: string;
  taskId: string;
  prompt: string;
  agent?: AgentId;
  origin: "manual" | "agent";
  sourceRef?: string;
  recordedAt: string;
  /**
   * @maxItems 32
   */
  materials: {
    path: string;
    role: "input" | "trace" | "delivery" | "correction";
    sha256: string;
    artifactId: string;
    bytes: number;
    retained: boolean;
    executable: boolean;
    available: boolean;
  }[];
  /**
   * @maxItems 64
   */
  gaps: string[];
  selected?: {
    artifactId: string;
    base64: string;
  };
}
export interface CaseResult {
  kind: "case";
  suite?: {
    id: string;
    revision: string;
  };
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
    /**
     * @maxItems 16
     */
    requires?: string[];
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
          mandatory?: boolean;
          kind: "command";
          command: string;
        }
      | {
          id: string;
          purpose: "improve" | "preserve";
          mandatory?: boolean;
          kind: "artifact";
          path: string;
          expectedSha256?: string;
        }
      | {
          id: string;
          purpose: "improve" | "preserve";
          mandatory?: boolean;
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
  attempts?: RoleAttempt[];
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
  origin: "manual" | "task" | "evaluation" | "skill_evaluation" | "correction" | "draft";
  createdAt: string;
  updatedAt: string;
  provenance?: {
    taskId?: string;
    evaluationId?: string;
    trial?: {
      evaluationId: string;
      runId: string;
      trialId: string;
      assessmentId: string;
    };
    source?: {
      path: string;
      line?: number;
    };
  };
  targetExisted: boolean;
  /**
   * @maxItems 16
   */
  requires?: string[];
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
        mandatory?: boolean;
        kind: "command";
        command: string;
      }
    | {
        id: string;
        purpose: "improve" | "preserve";
        mandatory?: boolean;
        kind: "artifact";
        path: string;
        expectedSha256?: string;
      }
    | {
        id: string;
        purpose: "improve" | "preserve";
        mandatory?: boolean;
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
export interface RoleAttempt {
  elapsedMs?: number;
  ownerAttemptId?: string;
  /**
   * @maxItems 128
   */
  evidenceReads?: string[];
  agent?: AgentId;
  model?: string;
  effort?: string;
  speed?: "fast";
  source?: "current" | "isolated";
  outputSha256?: string;
  attemptId: string;
  usage?: {
    status: "observed" | "unavailable";
    input?: number;
    cached?: number;
    output?: number;
    reasoning?: number;
    total?: number;
  };
  role: string;
  host?: {
    actor: "current" | "subagent";
    inheritance: "fresh" | "inherited" | "unknown";
    delegation?: "authorized";
    contractSha256: string;
    /**
     * @maxItems 64
     */
    evidence: string[];
    /**
     * @maxItems 32
     */
    gaps: string[];
  };
  inputSha256: string;
  status: "accepted" | "rejected";
  reason?: string;
}
export interface DiagnosisResult {
  kind: "diagnosis";
  diagnosisId: string;
  checkId: string;
  check?: CheckResult;
  environment?: DiagnosisEnvironment;
  behavior?: DiagnosisBehavior;
  /**
   * @maxItems 64
   */
  scope: {
    agent: AgentId;
    window: boolean;
  }[];
  taxonomy: string;
  program: string;
  partial: boolean;
  /**
   * @maxItems 256
   */
  gaps: string[];
  total: number;
  returned: number;
  truncated: boolean;
  cursor?: string;
  additionalCritical: number;
  affectedTasks: number;
  overview?: {
    findings: number;
    reviews: number;
    signals: number;
  };
  priority?: {
    status: "selected" | "insufficient" | "none" | "no_history";
    experiments?: number;
    focus?: {
      kind: "omission" | "detour" | "reviewed" | "inactive_test" | "active_task" | "reporting" | "investigate";
      issueId: string;
      detailId: string;
      execution: string;
      step: string;
      action: string;
      recovery?: string;
      alternative?: string;
      affected: number;
      comparable?: number;
      inconclusive: number;
      counterexample?: string;
      source?: string;
      line?: number;
      verifyFirst: boolean;
      version?: string;
      quote?: string;
      protect?: string;
      stageOrder?: {
        observed: number;
        durationMs: number;
        outerSuccess: number;
        /**
         * @maxItems 12
         */
        completed: string[];
        scope: string;
        standalone: string;
      };
      expectedChange?: string;
      verification?: string;
      summary?: string;
      submission?: string;
      followup?: string;
    };
  };
  /**
   * @maxItems 64
   */
  currentConfiguration?: {
    action: string;
    /**
     * @maxItems 4
     */
    leads: {
      source: string;
      line?: number;
      version: string;
      basis: string;
      quote?: string;
      relation?: "directive" | "coverage" | "entry" | "manager";
    }[];
  }[];
  /**
   * @maxItems 7
   */
  coverage: {
    layer: string;
    /**
     * @maxItems 64
     */
    staticRules: string[];
    historySteps: number;
    attributed: number;
  }[];
  history: {
    status: "not_requested" | "unavailable" | "empty" | "partial" | "observed";
    agent?: AgentId;
    from?: string;
    until?: string;
    zone?: string;
    completed: number;
    excerpts: number;
    trials?: number;
    /**
     * @maxItems 2048
     */
    tasks: {
      description?: string;
      execution: string;
      source: string;
      version: string;
      ended?: string;
      outcome: string;
      steps: number;
      unconfirmedFailures: number;
      /**
       * @maxItems 3
       */
      inspections?: DiagnosisInspection[];
      /**
       * @maxItems 12
       */
      requirements?: DiagnosisRequirement[];
      /**
       * @maxItems 16
       */
      reviewGaps?: string[];
      calls?: number;
      knownResults?: number;
      commandResults?: {
        commands: number;
        exits: number;
        nonzero: number;
      };
      turnTokens?: number;
      eligible?: boolean;
      attributed?: number;
      trial?: boolean;
      task?: string;
      /**
       * @maxItems 64
       */
      gaps: string[];
    }[];
    /**
     * @maxItems 64
     */
    outcomes: {
      outcome: string;
      tasks: number;
    }[];
    /**
     * @maxItems 64
     */
    excluded: {
      reason: string;
      count: number;
    }[];
  };
  analysis: {
    model?: string;
    sessions: number;
    status: "not_requested" | "partial" | "completed";
    /**
     * @maxItems 100
     */
    attempts: RoleAttempt[];
    /**
     * @maxItems 2048
     */
    uncovered: string[];
    /**
     * @maxItems 2048
     */
    skipped?: string[];
    shortlist?: {
      considered: number;
      candidates: number;
      /**
       * @maxItems 3
       */
      picks: {
        execution: string;
        step: string;
        source?: string;
        tasks: number;
        order?: {
          historicalTasks: number;
          matchingRootTasks: number;
          wholeCommandMs: number;
          outerSuccesses: number;
          scope: string;
          currentLine: number;
          currentVersion: string;
          rootTasksWithLaterNarrowerWrapperSuccess: number;
          narrowerWrapperSuccess?: {
            scope: string;
            step: string;
          };
        };
        reason: "requirement" | "reporting" | "interrupted" | "repeated" | "recurring" | "correction" | "detour";
      }[];
    };
    /**
     * @maxItems 2048
     */
    reviewed?: string[];
    parentDiagnosisId?: string;
    mode?: "selective" | "full";
    /**
     * @maxItems 2048
     */
    screened?: string[];
    /**
     * @maxItems 2048
     */
    selected?: string[];
    stop?: string;
    budget?: {
      sessions: number;
      maxTurns: number;
      timeoutMs: number;
      maxTokens?: number;
      taskTokens?: number;
    };
    /**
     * @maxItems 100
     */
    investigations?: {
      execution: string;
      turns: number;
      bytes: number;
      /**
       * @maxItems 20
       */
      reads: string[];
      stop?: string;
      firstRejection?: string;
      corrections?: number;
      inputBytes?: number;
      inputDigest?: string;
      dispatched?: number;
      dispatchedBytes?: number;
      firstDispatchMs?: number;
      firstReplyMs?: number;
      targetCited?: boolean;
      sourceCited?: boolean;
      outcome?: "diagnosis" | "inspected" | "gaps";
    }[];
  };
  /**
   * @maxItems 100000
   */
  issues: DiagnosisIssue[];
  /**
   * @maxItems 100000
   */
  details?: DiagnosisDetail[];
  draft?: {
    prompt?: string;
    representative: string;
    /**
     * @maxItems 64
     */
    materials: string[];
    /**
     * @maxItems 64
     */
    criteria: string[];
    /**
     * @maxItems 2048
     */
    counterexamples: string[];
    /**
     * @maxItems 64
     */
    missing: string[];
    verified: boolean;
  };
}
export interface CheckResult {
  candidate?: {
    changeId: string;
    revision: string;
  };
  assemblySha256: string;
  factsSha256: string;
  /**
   * @maxItems 8
   */
  harnesses?: Harness[];
  outputVersion: 2;
  kind: "check";
  checkId: string;
  project: string;
  cwd: string;
  /**
   * @maxItems 8
   */
  configurationAgents: AgentId[];
  agentVersions: {
    codex?: string;
    "claude-code"?: string;
    dsh?: string;
    antigravity?: string;
  };
  /**
   * @maxItems 8
   */
  capabilities: {
    agent: AgentId;
    discovery: boolean;
    loadObservation: boolean;
    isolatedExecution: boolean;
  }[];
  coverage?: {
    skillRoots: {
      agent: AgentId;
      path: string;
      origin: "agent" | "source";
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
  /**
   * @maxItems 64
   */
  incomparable?: string[];
  changes?: {
    new: number;
    resolved: number;
    removed: number;
    open: number;
    unmatched: number;
  };
  summary?: {
    reportPath: string;
    environment?: DiagnosisEnvironment;
    totals: {
      passed: number;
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
export interface Harness {
  agent: AgentId;
  surface: string;
  fingerprint: string;
  assets: HarnessAsset[];
  relations: {
    from: string;
    to?: string;
    path?: string;
    condition?: string;
    kind: "contains" | "provides" | "references" | "requires" | "triggers" | "overrides";
    state: "present" | "missing" | "unknown" | "blocked";
    fingerprint?: string;
  }[];
  gaps: string[];
}
export interface HarnessAsset {
  id: string;
  kind: "instruction" | "memory" | "skill" | "tool" | "agent" | "hook" | "extension" | "configuration";
  name: string;
  provider: string;
  layer: "workspace" | "user" | "managed" | "builtin" | "extension" | "runtime";
  path?: string;
  nativeId?: string;
  fingerprint?: string;
  activation: "always" | "on_demand" | "explicit" | "event" | "conditional";
  availability: "expected" | "shadowed" | "unconfirmed" | "blocked";
  reason?: string;
}
export interface Finding {
  id: string;
  subject: string;
  rule: string;
  revision: string;
  agent: AgentId;
  agentVersion?: string;
  cwd: string;
  status: "passed" | "issue" | "unconfirmed" | "not_applicable";
  effect: "defect" | "advice" | "policy";
  severity: "info" | "warning" | "error";
  maturity: "static" | "documented" | "observed";
  scope: "workspace" | "task";
  fact?: StaticObservation;
  message: string;
  /**
   * @maxItems 12
   */
  evidence: Evidence[];
  repairable?: boolean;
  approval?: boolean;
  causedBy?: string;
  evidenceOmitted?: number;
  previousStatus?: "passed" | "issue" | "unconfirmed" | "not_applicable";
  correspondence?: "matched" | "removed" | "new" | "unmatched" | "revision_changed" | "scope_changed";
}
export interface StaticObservation {
  state: "present" | "missing" | "unknown" | "invalid" | "irrelevant" | "blocked" | "shadowed";
  target?: "package" | "script" | "make" | "reference" | "variable";
  name?: string;
  provider?: string;
  host?: string;
  approval?: boolean;
  constraint?: "outside" | "truncated" | "omitted" | "generated" | "conditional";
}
export interface Evidence {
  source: string;
  basis: "static" | "agent_observation" | "execution";
  fingerprint?: string;
  detail: string;
  line?: number;
  column?: number;
}
export interface DiagnosisEnvironment {
  project: string;
  cwd: string;
  /**
   * @maxItems 8
   */
  configurationAgents: AgentId[];
  agentVersions: {
    codex?: string;
    "claude-code"?: string;
    dsh?: string;
    antigravity?: string;
  };
  assets: number;
  /**
   * @maxItems 8
   */
  counts: {
    kind: "instruction" | "memory" | "skill" | "tool" | "agent" | "hook" | "extension" | "configuration";
    count: number;
  }[];
  /**
   * @maxItems 8
   */
  examples: {
    agent: AgentId;
    id: string;
    kind: "instruction" | "memory" | "skill" | "tool" | "agent" | "hook" | "extension" | "configuration";
    name: string;
    path?: string;
    fingerprint?: string;
    layer: "workspace" | "user" | "managed" | "builtin" | "extension" | "runtime";
    activation: "always" | "on_demand" | "explicit" | "event" | "conditional";
    availability: "expected" | "shadowed" | "unconfirmed" | "blocked";
  }[];
  /**
   * @maxItems 8
   */
  gaps: string[];
  excluded: number;
  truncated: boolean;
  omitted: boolean;
  reportPath: string;
}
export interface DiagnosisBehavior {
  completed: number;
  conclusive: number;
  unknown: number;
  /**
   * @maxItems 12
   */
  checks: {
    action: string;
    mode: "required" | "forbidden";
    passed: number;
    failed: number;
    unknown: number;
    example?: string;
    counterexample?: string;
  }[];
  omitted: number;
  recovered: number;
  recoveryExample?: string;
  corrections: number;
  correctionExample?: string;
  durationMs?: number;
  tokens?: number;
  followUp?: {
    revision: string;
    appliedAt?: string;
    matched: number;
    recurred: number;
    unknown: number;
    example?: string;
    status: "missing_time" | "no_tasks" | "unconfirmed" | "observed";
  };
}
export interface DiagnosisInspection {
  asset: string;
  source: string;
  version: string;
  line: number;
  quote: string;
  conclusion: string;
}
export interface DiagnosisRequirement {
  action: string;
  mode: "required" | "forbidden";
  status: "passed" | "failed" | "unknown" | "not_observed" | "omitted" | "violated" | "respected";
  /**
   * @maxItems 16
   */
  steps: string[];
}
export interface DiagnosisIssue {
  id: string;
  title: string;
  category?: "finding" | "review" | "signal";
  fact?: StaticObservation;
  verificationAction?: string;
  location?: {
    source: string;
    line?: number;
  };
  recovered: number;
  unresolved: number;
  severity: "unknown" | "low" | "medium" | "high";
  basis: string;
  findingId?: string;
  rule?: string;
  repairable?: boolean;
  /**
   * @maxItems 2048
   */
  diagnoses: string[];
  /**
   * @maxItems 2048
   */
  flaws: {
    id: string;
    mechanism: string;
    /**
     * @maxItems 2048
     */
    diagnoses: string[];
    /**
     * @maxItems 64
     */
    layers: string[];
    tasks: number;
    /**
     * @maxItems 2048
     */
    evidence: string[];
  }[];
  affected: number;
  retries: number;
  comparable?: number;
  inconclusive: number;
  /**
   * @maxItems 2048
   */
  counterexamples: string[];
  /**
   * @maxItems 64
   */
  gaps: string[];
  /**
   * @maxItems 64
   */
  next: ("diagnosis_show" | "diagnosis_draft" | "improvement_start")[];
  durationMs?: number;
  tokens?: number;
}
export interface DiagnosisDetail {
  id: string;
  execution: string;
  source: string;
  version: string;
  ended?: string;
  outcome: string;
  opportunity?: {
    asset: string;
    step: string;
    source: string;
    version: string;
    line: number;
    quote: string;
    change: string;
    protect: string;
  };
  reporting?: {
    failed: string;
    passed: string;
    submission: string;
    scope: string;
    subset: string;
    claim: string;
  };
  omission?: string;
  hypothesis?: boolean;
  expectation: string;
  observation: string;
  /**
   * @maxItems 512
   */
  evidence: string[];
  /**
   * @maxItems 512
   */
  recovery: string[];
  /**
   * @maxItems 64
   */
  gaps: string[];
  /**
   * @maxItems 4
   */
  leads?: {
    source: string;
    line?: number;
    version: string;
    basis: string;
    quote?: string;
    relation?: "directive" | "coverage" | "entry" | "manager";
  }[];
  matchedScript?: {
    step: string;
    suiteNotStarted: boolean;
  };
  /**
   * @maxItems 16
   */
  reviewGaps?: string[];
  /**
   * @maxItems 512
   */
  reviewCandidates?: string[];
  expectedChange?: string;
  severity?: "low" | "medium" | "high";
  /**
   * @maxItems 512
   */
  followup?: string[];
  interpretation?: string;
  suggestion?: string;
  signature?: string;
  /**
   * @maxItems 512
   */
  candidates: string[];
  /**
   * @maxItems 512
   */
  responsible: string[];
  /**
   * @maxItems 512
   */
  counterevidence: string[];
  test: string;
  /**
   * @maxItems 224
   */
  responsibilities?: {
    layer: string;
    anchor: string;
    /**
     * @maxItems 512
     */
    steps: string[];
    mechanism: string;
    reason: string;
    defect?: string;
    component?: string;
    implementation?: string;
    expectedChange?: string;
  }[];
  reason?: string;
  mechanism?: string;
  anchor?: string;
  defect?: string;
  confidence?: string;
  /**
   * @maxItems 64
   */
  layers: string[];
  /**
   * @maxItems 512
   */
  steps: {
    id: string;
    action: string;
    command?: string;
    signal?: string;
    verdict?: string;
    criterion?: string;
    callCount?: number;
    usageRef?: string;
    /**
     * @maxItems 512
     */
    calls?: {
      id: string;
      action: string;
      command?: string;
      /**
       * @maxItems 512
       */
      locations: string[];
      result: string;
      transport?: string;
      acknowledgement: boolean;
      exit?: number;
    }[];
    /**
     * @maxItems 512
     */
    anchors?: {
      asset: string;
      version: string;
      location: string;
      role: string;
    }[];
    /**
     * @maxItems 512
     */
    locations: string[];
    status: string;
    started?: string;
    ended?: string;
    directory?: string;
    transport?: string;
    /**
     * @maxItems 512
     */
    effects?: {
      target: string;
      before?: string;
      after?: string;
      status: string;
      scope: string;
    }[];
    result: string;
    effect: string;
    /**
     * @maxItems 64
     */
    candidates: string[];
    durationMs?: number;
    tokens?: number;
  }[];
  /**
   * @maxItems 4096
   */
  links: {
    from: string;
    to: string;
    family: string;
    basis: string;
  }[];
}
export interface AssessmentResult {
  kind: "assessment";
  reference: {
    evaluationId: string;
    runId: string;
    trialId: string;
    assessmentId: string;
  };
  previous?: {
    evaluationId: string;
    runId: string;
    trialId: string;
    assessmentId: string;
  };
  scoringSha256: string;
  comparedWith?: {
    evaluationId: string;
    runId: string;
    trialId: string;
    assessmentId: string;
  };
  origin: "original" | "rescore" | "human";
  human?: {
    source: "terminal";
    comment: string;
    /**
     * @maxItems 8
     */
    criteria: string[];
  };
  createdAt: string;
  rulesSha256: string;
  evidenceSha256: string;
  reviewer?: string;
  requestId?: string;
  executionScopeSha256?: string;
  /**
   * @maxItems 8
   */
  criteria: EvaluationCriterionResult[];
  /**
   * @maxItems 65
   */
  attempts?: RoleAttempt[];
  /**
   * @maxItems 8
   */
  comparisons?: EvaluationComparison[];
}
export interface EvaluationCriterionResult {
  mandatory?: boolean;
  /**
   * @maxItems 3
   */
  reviews?: {
    stage: "initial" | "followup" | "conflict";
    disputed?: boolean;
    attemptId: string;
    status: "pass" | "fail" | "unconfirmed";
    reason: string;
    quote: string;
    beforeQuote?: string;
    gap?: string;
    artifactPath?: string;
    /**
     * @maxItems 12
     */
    itemIds?: string[];
    /**
     * @maxItems 12
     */
    leads?: string[];
  }[];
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
  /**
   * @maxItems 256
   */
  timeouts?: {
    id: string;
    side: "baseline" | "candidate";
    usage: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
    };
  }[];
  kind: "skill_evaluation";
  evaluationId: string;
  changeId: string;
  revision: string;
  agent: AgentId;
  agentVersion?: string;
  model?: string;
  effort?: string;
  speed?: "fast";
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
    prompt: string;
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
  improvement?: ImprovementPlan;
}
export interface EvaluationPlan {
  /**
   * @minItems 1
   * @maxItems 7
   */
  companions?: string[];
  methodSha256: string;
  interactionSha256: string;
  reviewPolicy: {
    discovery: boolean;
    followup: boolean;
    conflict: boolean;
  };
  lessonBinding?: string;
  reviews: {
    content: boolean;
    blind: boolean;
  };
  staticCheck?: {
    /**
     * @maxItems 64
     */
    materials: {
      path: string;
      sha256: string;
    }[];
    reference: {
      checkId: string;
      /**
       * @minItems 1
       * @maxItems 32
       */
      rules: string[];
    };
    factsSha256: string;
    assemblySha256: string;
    /**
     * @maxItems 32
     */
    revisions: {
      rule: string;
      revision: string;
    }[];
  };
  effort?: string;
  speed?: "fast";
  reviewerAgent?: AgentId;
  reviewerEffort?: string;
  reviewerSpeed?: "fast";
  reviewerModel?: string;
  probeOnly?: boolean;
  reviewerBinding?: string;
  scoringSha256: string;
  assemblySha256?: string;
  contextSha256?: string;
  parentRun?: {
    kind: "suite" | "exploration";
    id: string;
  };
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
    assessmentId: string;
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
  agent: AgentId;
  model: string;
  agentVersion?: string;
  isolation?: string;
  /**
   * @maxItems 16
   */
  requires?: string[];
  environment?: {
    provider: string;
    revision: number;
    platform: string;
    arch: string;
    isolation: string;
    fingerprint: string;
    permissions: {
      network: "none";
      write: "trial-only";
    };
    /**
     * @maxItems 16
     */
    tools: {
      name: string;
      sha256: string;
      version: string;
    }[];
  };
  environmentError?: string;
  promptSha256: string;
  snapshotSha256: string;
  source?: {
    path: string;
    line?: number;
    sha256: string;
  };
  /**
   * @maxItems 128
   */
  inputs: {
    path: string;
    sha256: string;
    executable: boolean;
    workspaceDependency?: boolean;
  }[];
  /**
   * @minItems 1
   * @maxItems 8
   */
  criteria: (
    | {
        id: string;
        purpose: "improve" | "preserve";
        mandatory?: boolean;
        kind: "command";
        command: string;
      }
    | {
        id: string;
        purpose: "improve" | "preserve";
        mandatory?: boolean;
        kind: "artifact";
        path: string;
        expectedSha256?: string;
      }
    | {
        id: string;
        purpose: "improve" | "preserve";
        mandatory?: boolean;
        kind: "content";
        path: string;
        rubric: string;
      }
  )[];
  trialTimeoutMs: number;
  runTimeoutMs: number;
  maxSessions: number;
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
  runState?: RunState;
  probe?: {
    reference: {
      evaluationId: string;
      runId: string;
      trialId: string;
    };
    sha256: string;
  };
  segmentId?: string;
  executionScopeSha256?: string;
  sessions: number;
  usage?: {
    execution: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
      observedSubtotal?: {
        input?: number;
        cached?: number;
        output?: number;
        reasoning?: number;
        total?: number;
      };
    };
    overhead: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
      observedSubtotal?: {
        input?: number;
        cached?: number;
        output?: number;
        reasoning?: number;
        total?: number;
      };
    };
    baseline?: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
      observedSubtotal?: {
        input?: number;
        cached?: number;
        output?: number;
        reasoning?: number;
        total?: number;
      };
    };
    candidate?: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
      observedSubtotal?: {
        input?: number;
        cached?: number;
        output?: number;
        reasoning?: number;
        total?: number;
      };
    };
  };
  runId: string;
  status: "running" | "completed" | "failed" | "cancelled" | "interrupted" | "awaiting_review" | "stopped";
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
    assessmentId: string;
  };
  baseline?: {
    evaluationId: string;
    runId: string;
    trialId: string;
    assessmentId: string;
  };
  /**
   * @maxItems 65
   */
  attempts?: RoleAttempt[];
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
export interface RunState {
  id: string;
  parent?: {
    kind: "suite" | "exploration";
    id: string;
  };
  status: "running" | "paused" | "completed" | "failed";
  reason?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  continueToken?: string;
  budget: {
    timeoutMs: number;
    maxSessions: number;
    steps?: number;
  };
  usage: {
    elapsedMs: number;
    sessions: number;
    reserved: number;
    steps?: number;
  };
}
export interface EvaluationTrial {
  reviewPending?: boolean;
  actual?: {
    agent: AgentId;
    model: string;
    effort?: string;
    serviceTier?: string;
  };
  usage?: {
    status: "observed" | "unavailable";
    input?: number;
    cached?: number;
    output?: number;
    reasoning?: number;
    total?: number;
  };
  trace?: {
    complete: boolean;
    environmentSha256?: string;
    detailSha256?: string;
    detailPath?: string;
    harness?: {
      target: string;
      sha256: string | null;
      status: "observed" | "absent" | "unconfirmed";
      /**
       * @maxItems 7
       */
      companions?: {
        path: string;
        sha256: string | null;
        status: "observed" | "absent" | "unconfirmed" | "unsupported";
      }[];
      /**
       * @maxItems 64
       */
      sources: {
        path: string;
        sha256: string;
      }[];
    };
    /**
     * @maxItems 64
     */
    events: {
      itemId: string;
      phase: "started" | "finished";
      kind: "command" | "fileChange";
      commandSha256?: string;
      tool?: string;
      exitCode?: number;
      path?: string;
      durationMs?: number;
    }[];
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
  attempts?: RoleAttempt[];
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
export interface ImprovementPlan {
  method: string;
  methodRevision: string;
  /**
   * @maxItems 7
   */
  capabilities: (
    | "evidence.read"
    | "evidence.correction"
    | "revision.register"
    | "check.recheck"
    | "evaluation.execute"
    | "evaluation.compare"
    | "agent.invoke"
  )[];
  reuseBaseline?: {
    evaluationId: string;
    runId: string;
    trialId: string;
    assessmentId: string;
  };
  reuseProposal?: string;
  preview?: {
    editScope?: {
      source: "explicit" | "discovery";
      sha256: string;
      /**
       * @maxItems 8
       */
      files: {
        path: string;
        /**
         * @maxItems 8
         */
        components: string[];
        trial: string;
        action: "create" | "edit" | "read";
        reason: string;
      }[];
      /**
       * @maxItems 40
       */
      dependencies: string[];
      /**
       * @maxItems 40
       */
      gaps: string[];
    };
    mode: string;
    stop: string;
    deliverable: string;
    sessions: number;
    direction?: string;
  };
  estimate: {
    sessions: number;
  };
  verification: "behavioral" | "static" | "proposal";
  /**
   * @maxItems 100
   */
  deliveryRoles: string[];
  /**
   * @maxItems 16
   */
  sessions: string[];
  budget: {
    reuse?: string;
    reuseBaseline?: {
      evaluationId: string;
      runId: string;
      trialId: string;
      assessmentId: string;
    };
    options?: {
      [k: string]: string | string[];
    };
    /**
     * @maxItems 16
     */
    currentRoles?: string[];
    steps?: number;
    /**
     * @minItems 1
     * @maxItems 8
     */
    findings?: {
      checkId: string;
      findingId: string;
    }[];
    issue?: {
      diagnosisId: string;
      issueId: string;
    };
    deliveryChecks?: string;
    improverAgent?: AgentId;
    improverEffort?: string;
    improverSpeed?: "fast";
    improverSource?: "current" | "isolated";
    maxConcurrency?: number;
    improverModel?: string;
    goal: string;
    preserve: string;
    maxSessions: number;
    timeoutMs: number;
  };
  sessionBinding?: string;
  improverGap?: string;
  assemblySha256: string;
}
export interface SuiteResult {
  runState?: RunState;
  sourceSuiteRunId?: string;
  methodSha256: string;
  interactionSha256?: string;
  reduction: "mean" | "all";
  effort?: string;
  speed?: "fast";
  reviewerAgent?: AgentId;
  reviewerEffort?: string;
  reviewerSpeed?: "fast";
  reviewerModel?: string;
  needs: {
    task: boolean;
    skill: boolean;
    content: boolean;
    blind: boolean;
  };
  kind: "suite";
  segmentId?: string;
  assemblySha256?: string;
  executionScopeSha256?: string;
  project: string;
  suiteRunId: string;
  suite?: {
    id: string;
    revision: string;
  };
  mode: "regression" | "model_upgrade" | "harness_pruning";
  agent: AgentId;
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
   * @maxItems 320
   */
  rows: SuiteRow[];
  summary?: {
    reduction: "mean" | "all";
    /**
     * @maxItems 64
     */
    cases: {
      purpose: "improve" | "preserve" | "observe";
      metric: "task_pass" | "activation";
      planned: number;
      valid: number;
      delta?: number;
      caseId: string;
      revision: string;
      preference?: {
        wins: number;
        ties: number;
        losses: number;
        unconfirmed: number;
        outcome: "improved" | "unchanged" | "regressed" | "unconfirmed";
      };
      outcome: "improved" | "unchanged" | "regressed" | "incomparable" | "unconfirmed";
      baseline?: number;
      candidate?: number;
      minimum?: number;
      /**
       * @maxItems 5
       */
      failures: number[];
      /**
       * @maxItems 5
       */
      regressions: number[];
      /**
       * @maxItems 5
       */
      gaps: string[];
    }[];
    /**
     * @maxItems 6
     */
    totals: {
      purpose: "improve" | "preserve" | "observe";
      metric: "task_pass" | "activation";
      planned: number;
      valid: number;
      delta?: number;
      completeCases: number;
      counts: {
        improved: number;
        unchanged: number;
        regressed: number;
        incomparable: number;
        unconfirmed: number;
      };
    }[];
  };
  estimatedSessions: number;
  maxSessions: number;
  sessions: number;
  trialTimeoutMs?: number;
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
      observedSubtotal?: {
        input?: number;
        cached?: number;
        output?: number;
        reasoning?: number;
        total?: number;
      };
    };
    overhead: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
      observedSubtotal?: {
        input?: number;
        cached?: number;
        output?: number;
        reasoning?: number;
        total?: number;
      };
    };
    baseline?: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
      observedSubtotal?: {
        input?: number;
        cached?: number;
        output?: number;
        reasoning?: number;
        total?: number;
      };
    };
    candidate?: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
      observedSubtotal?: {
        input?: number;
        cached?: number;
        output?: number;
        reasoning?: number;
        total?: number;
      };
    };
  };
  changeId?: string;
  revision?: string;
}
export interface SuiteRow {
  environmentError?: string;
  caseId: string;
  revision: string;
  title: string;
  target: string;
  caseType: "task" | "skill_trigger";
  metric: "task_pass" | "activation";
  purpose: "improve" | "preserve" | "observe";
  repetitions: 1 | 3 | 5;
  repetition: number;
  threshold: number;
  pair?: {
    preference?: "win" | "tie" | "loss" | "unconfirmed";
    before?: number;
    after?: number;
    failure: boolean;
    regression: boolean;
    incomparable?: boolean;
    gap?: string;
  };
  status: "pending" | "running" | "completed" | "failed" | "skipped";
  reason?: string;
  /**
   * @maxItems 36
   */
  stalePaths?: string[];
  scopeSha256: string;
  sessions: number;
  minimumSessions: number;
  plannedChecks: number;
  /**
   * @maxItems 2
   */
  children?: {
    evaluationId: string;
    allocated: number;
    spent: number;
    closed: boolean;
  }[];
  /**
   * @maxItems 2
   */
  trials?: {
    evaluationId: string;
    runId: string;
    trialId: string;
    assessmentId: string;
  }[];
  /**
   * @maxItems 2
   */
  skillEvaluationIds?: string[];
  /**
   * @maxItems 24
   */
  prompts?: {
    id: string;
    prompt: string;
  }[];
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
    mandatory?: boolean;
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
      observedSubtotal?: {
        input?: number;
        cached?: number;
        output?: number;
        reasoning?: number;
        total?: number;
      };
    };
    overhead: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
      observedSubtotal?: {
        input?: number;
        cached?: number;
        output?: number;
        reasoning?: number;
        total?: number;
      };
    };
    baseline?: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
      observedSubtotal?: {
        input?: number;
        cached?: number;
        output?: number;
        reasoning?: number;
        total?: number;
      };
    };
    candidate?: {
      status: "observed" | "unavailable";
      input?: number;
      cached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
      observedSubtotal?: {
        input?: number;
        cached?: number;
        output?: number;
        reasoning?: number;
        total?: number;
      };
    };
  };
}
export interface ImprovementResult {
  kind: "improvement";
  hostReview?: RoleAttempt;
  tokenUsage?: {
    total: {
      sessions: number;
      observed: number;
      input?: number;
      cached?: number;
      uncached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
      cacheHitRate?: number;
    };
    /**
     * @maxItems 10000
     */
    roles: {
      role: string;
      sessions: number;
      observed: number;
      input?: number;
      cached?: number;
      uncached?: number;
      output?: number;
      reasoning?: number;
      total?: number;
      cacheHitRate?: number;
    }[];
    currentSessionCalls: number;
    unattributedSessions: number;
  };
  project: string;
  method: string;
  methodRevision: string;
  explorationId: string;
  assemblySha256: string;
  verification?: {
    kind: "behavioral" | "static";
    status: "pending" | "passed" | "failed" | "unverified" | "unchanged";
    reason: string;
    attemptId?: string;
    reference?: {
      evaluationId: string;
      runId: string;
      trialId: string;
      assessmentId: string;
    };
    recheckId?: string;
  };
  /**
   * @maxItems 256
   */
  gaps: string[];
  /**
   * @maxItems 4
   */
  lessons: {
    lessonId: string;
    revision: string;
  }[];
  decision?: "no_change" | "review" | "verify" | "select";
  source:
    | {
        baseline: {
          evaluationId: string;
          runId: string;
          trialId: string;
          assessmentId: string;
        };
        planId?: string;
      }
    | {
        checkId: string;
        findingId: string;
      }
    | {
        proposalId: string;
      };
  preview?: {
    editScope?: {
      source: "explicit" | "discovery";
      sha256: string;
      /**
       * @maxItems 8
       */
      files: {
        path: string;
        /**
         * @maxItems 8
         */
        components: string[];
        trial: string;
        action: "create" | "edit" | "read";
        reason: string;
      }[];
      /**
       * @maxItems 40
       */
      dependencies: string[];
      /**
       * @maxItems 40
       */
      gaps: string[];
    };
    mode: string;
    stop: string;
    deliverable: string;
    sessions: number;
    direction?: string;
  };
  reuse?: string;
  /**
   * @maxItems 8
   */
  observations?: {
    criterionId: string;
    before: string;
    after: string;
    outcome: string;
  }[];
  status: "ready" | "running" | "paused" | "awaiting_review" | "awaiting_proposal" | "stopped";
  segmentId?: string;
  reason?: string;
  runState?: RunState;
  handoff?: {
    handoffId: string;
    role: string;
    inputPath: string;
    baselinePath: string;
    contractPath?: string;
    contractSha256?: string;
  };
  /**
   * @maxItems 10000
   */
  attempts: {
    attemptId: string;
    role: string;
    reason: string;
    metadata?: {
      [k: string]: string;
    };
    reusedFrom?: string;
    revision?: {
      changeId: string;
      revision: string;
    };
    evidence?: {
      evaluationId: string;
      runId: string;
      trialId: string;
    };
    recheckId?: string;
    /**
     * @maxItems 8
     */
    rechecks?: {
      checkId: string;
      findingId: string;
      recheckId: string;
      passed: boolean;
    }[];
  }[];
  /**
   * @maxItems 10000
   */
  candidates: {
    changeId: string;
    revision: string;
  }[];
  selection?: DeliverySelection;
}
export interface DeliverySelection {
  seal: string;
  /**
   * @maxItems 4
   */
  artifacts: EvaluationArtifact[];
  comparisonId: string;
  revision?: {
    changeId: string;
    revision: string;
  };
  /**
   * @maxItems 100
   */
  pool: {
    evaluationId: string;
    runId: string;
    trialId: string;
  }[];
  selected?: {
    evaluationId: string;
    runId: string;
    trialId: string;
  };
  reason: string;
  /**
   * @maxItems 100
   */
  excluded: {
    trial: {
      evaluationId: string;
      runId: string;
      trialId: string;
    };
    reason: string;
  }[];
  /**
   * @maxItems 100
   */
  attempts: RoleAttempt[];
}
export interface ExplorationResult {
  runState?: RunState;
  preview?: {
    editScope?: {
      source: "explicit" | "discovery";
      sha256: string;
      /**
       * @maxItems 8
       */
      files: {
        path: string;
        /**
         * @maxItems 8
         */
        components: string[];
        trial: string;
        action: "create" | "edit" | "read";
        reason: string;
      }[];
      /**
       * @maxItems 40
       */
      dependencies: string[];
      /**
       * @maxItems 40
       */
      gaps: string[];
    };
    mode: string;
    stop: string;
    deliverable: string;
    sessions: number;
    direction?: string;
  };
  planId?: string;
  /**
   * @maxItems 8
   */
  observations?: {
    criterionId: string;
    before: string;
    after: string;
    outcome: string;
  }[];
  explorationId: string;
  method: string;
  methodRevision: string;
  completedSteps: number;
  /**
   * @maxItems 4
   */
  lessons: {
    lessonId: string;
    revision: string;
  }[];
  decision?: "no_change" | "select" | "verify";
  /**
   * @maxItems 10000
   */
  nominations?: string[];
  /**
   * @maxItems 50
   */
  controls?: ControlTrial[];
  pendingSelection?: {
    /**
     * @maxItems 100
     */
    pool: {
      evaluationId: string;
      runId: string;
      trialId: string;
    }[];
    /**
     * @maxItems 100
     */
    attempts: RoleAttempt[];
  };
  handoff?: {
    handoffId: string;
    role: string;
    inputPath: string;
    baselinePath: string;
    contractPath?: string;
    contractSha256?: string;
  };
  kind: "exploration";
  outputVersion: 4;
  baseline: {
    evaluationId: string;
    runId: string;
    trialId: string;
    assessmentId: string;
  };
  segmentId?: string;
  assemblySha256?: string;
  budget: {
    reuse?: string;
    reuseBaseline?: {
      evaluationId: string;
      runId: string;
      trialId: string;
      assessmentId: string;
    };
    options?: {
      [k: string]: string | string[];
    };
    /**
     * @maxItems 16
     */
    currentRoles?: string[];
    steps?: number;
    /**
     * @minItems 1
     * @maxItems 8
     */
    findings?: {
      checkId: string;
      findingId: string;
    }[];
    issue?: {
      diagnosisId: string;
      issueId: string;
    };
    deliveryChecks?: string;
    improverAgent?: AgentId;
    improverEffort?: string;
    improverSpeed?: "fast";
    improverSource?: "current" | "isolated";
    maxConcurrency?: number;
    improverModel?: string;
    goal: string;
    preserve: string;
    maxSessions: number;
    timeoutMs: number;
  };
  sessions: number;
  elapsedMs: number;
  status: "running" | "ready" | "stopped" | "awaiting_review" | "paused" | "awaiting_proposal";
  reason?: string;
  /**
   * @maxItems 100
   */
  batches: ExplorationBatch[];
  selection?: DeliverySelection;
}
export interface ControlTrial {
  operationId: string;
  evaluationId: string;
  allocation: {
    allocated: number;
    spent: number;
    closed: boolean;
  };
  trial?: {
    evaluationId: string;
    runId: string;
    trialId: string;
  };
  reason?: string;
}
export interface ExplorationBatch {
  completed?: boolean;
  reason?: string;
  origin?: {
    evaluationId: string;
    runId: string;
    trialId: string;
  };
  cursor?: {
    [k: string]: string | string[];
  };
  requestId: string;
  /**
   * @maxItems 100
   */
  calls: RoleAttempt[];
  /**
   * @maxItems 100
   */
  attempts: (
    | {
        proposalSha256?: string;
        reusedFrom?: string;
        attemptId: string;
        role: string;
        source: "current" | "isolated" | "method";
        inputSha256: string;
        action: string;
        explanation: string;
        reason: string;
        /**
         * @maxItems 64
         */
        notes?: string[];
        /**
         * @maxItems 100
         */
        parents: {
          changeId: string;
          revision: string;
        }[];
        metadata?: {
          [k: string]: string;
        };
        kind: "edit" | "reuse";
        /**
         * @maxItems 8
         */
        rechecks?: {
          checkId: string;
          findingId: string;
          recheckId: string;
          passed: boolean;
        }[];
        changeId: string;
        revision: string;
        allocation?: {
          allocated: number;
          spent: number;
          closed: boolean;
        };
        /**
         * @maxItems 16
         */
        references?: {
          evaluationId: string;
          runId: string;
          trialId: string;
          assessmentId?: string;
        }[];
        /**
         * @maxItems 16
         */
        citations?: {
          reference: {
            evaluationId: string;
            runId: string;
            trialId: string;
            assessmentId?: string;
          };
          criterionId: string;
          attemptId?: string;
        }[];
        evidence: string;
        evaluationId?: string;
        probe?: {
          evaluationId: string;
          runId: string;
          trialId: string;
        };
        verification?: {
          evaluationId: string;
          runId: string;
          trialId: string;
          assessmentId: string;
        };
        eligible: boolean;
      }
    | {
        proposalSha256?: string;
        reusedFrom?: string;
        attemptId: string;
        role: string;
        source: "current" | "isolated" | "method";
        inputSha256: string;
        action: string;
        explanation: string;
        reason: string;
        /**
         * @maxItems 64
         */
        notes?: string[];
        /**
         * @maxItems 100
         */
        parents: {
          changeId: string;
          revision: string;
        }[];
        metadata?: {
          [k: string]: string;
        };
        kind: "original";
        control?: ControlTrial;
      }
    | {
        proposalSha256?: string;
        reusedFrom?: string;
        attemptId: string;
        role: string;
        source: "current" | "isolated" | "method";
        inputSha256: string;
        action: string;
        explanation: string;
        reason: string;
        /**
         * @maxItems 64
         */
        notes?: string[];
        /**
         * @maxItems 100
         */
        parents: {
          changeId: string;
          revision: string;
        }[];
        metadata?: {
          [k: string]: string;
        };
        kind: "skip" | "pending";
      }
  )[];
  /**
   * @maxItems 200
   */
  gaps: string[];
}
export interface ReflectionResult {
  exploration?: {
    explorationId: string;
    baseline: {
      evaluationId: string;
      runId: string;
      trialId: string;
      assessmentId: string;
    };
    seal: string;
    reason: string;
    /**
     * @maxItems 15
     */
    attempts: {
      attemptId: string;
      trial: {
        evaluationId: string;
        runId: string;
        trialId: string;
      };
      revision?: {
        changeId: string;
        revision: string;
      };
      selected: boolean;
      /**
       * @maxItems 64
       */
      components: {
        line: number;
        sha256: string;
      }[];
    }[];
  };
  origin?: "current" | "isolated";
  kind: "reflection";
  outputVersion: 1;
  project: string;
  hostReview?: {
    handoffId: string;
    outputSha256: string;
    actor: "current" | "subagent";
    inheritance: "fresh" | "inherited" | "unknown";
    /**
     * @maxItems 64
     */
    evidence: string[];
    /**
     * @maxItems 32
     */
    gaps: string[];
  };
  reflectionId?: string;
  agent: AgentId;
  reflectorAgent?: AgentId;
  /**
   * @maxItems 14
   */
  alternatives?: Attribution[];
  attribution?: Attribution;
  verification?: {
    evaluationId: string;
    runId: string;
    trialId: string;
    assessmentId: string;
  };
  source?: {
    path: string;
    line?: number;
    sha256: string;
  };
  /**
   * @maxItems 2
   */
  attempts: RoleAttempt[];
  gap?: string;
  proposal?: {
    cue: string;
    practice: string;
    observation: string;
    evidence: string;
    hypothesis: string;
    nextTest: string;
    limitation: string;
  };
  noEntry?: string;
  /**
   * @maxItems 64
   */
  edits?: {
    line: number;
    evidence: string;
    delta: string;
    limitation: string;
  }[];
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
    assessmentId: string;
  };
  baseline?: {
    evaluationId: string;
    runId: string;
    trialId: string;
    assessmentId: string;
  };
  /**
   * @maxItems 100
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
export interface AgentList {
  kind: "agents";
  /**
   * @maxItems 8
   */
  agents: {
    agent: AgentId;
    availability: "available" | "unavailable" | "unknown";
    login?: "signed_in" | "signed_out" | "api_key" | "gateway" | "unknown";
    version?: string;
    gap?: string;
    capabilities: {
      harness: boolean;
      trace: boolean;
      models: boolean;
      execution: boolean;
      readOnly: boolean;
      skill: boolean;
    };
  }[];
}
export interface ModelList {
  kind: "models";
  agent: AgentId;
  gap?: string;
  /**
   * @maxItems 1024
   */
  models: {
    model: string;
    /**
     * @maxItems 32
     */
    efforts: string[];
    fast: "supported" | "unsupported" | "unknown";
  }[];
}
