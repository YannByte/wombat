/* Generated from TypeScript contracts. Run pnpm contracts:generate. */

export type Model =
  | ImprovementPlan
  | ImprovementResult
  | ExplorationResult
  | DeliverySelection
  | ControlTrial
  | ExplorationBatch
  | ReflectionResult
  | EvaluationResult
  | EvaluationRun
  | EvaluationTrial
  | EvaluationPlan
  | Attribution
  | RoleAttempt;
export type AgentId = "codex" | "claude-code" | "dsh" | "antigravity";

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
export interface EvaluationArtifact {
  path: string;
  status: "new" | "changed" | "unchanged" | "missing" | "unreadable";
  partial: boolean;
  sha256?: string;
  bytes?: number;
  storedPath?: string;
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
