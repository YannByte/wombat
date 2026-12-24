/* Generated from TypeScript contracts. Run pnpm contracts:generate. */

export type Model =
  | SuiteRow
  | SuiteResult
  | AssessmentResult
  | EvaluationResult
  | EvaluationPlan
  | TrialSpec
  | EvaluationRun
  | EvaluationTrial
  | EvaluationArtifact
  | EvaluationCriterionResult
  | EvaluationComparison
  | SkillEvaluation
  | SkillDiscoveryResult
  | SkillCaseResult
  | ExplorationResult
  | EvaluationCase
  | CaseResult;
export type AgentId = "codex" | "claude-code" | "dsh" | "antigravity";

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
export interface LessonUse {
  lessonId: string;
  revision: string;
  basis: "convention" | "observation" | "holdout";
  effect: "criterion" | "component" | "practice";
  criterionId?: string;
  sha256?: string;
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
