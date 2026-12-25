/* Generated from TypeScript contracts. Run pnpm contracts:generate. */

export type Model =
  | DiagnosisEnvironment
  | DiagnosisBehavior
  | StaticObservation
  | Finding
  | DiagnosisResult
  | DiagnosisInspection
  | DiagnosisRequirement
  | DiagnosisIssue
  | DiagnosisDetail
  | CheckResult
  | Evidence
  | AgentId;
export type AgentId = "codex" | "claude-code" | "dsh" | "antigravity";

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
export interface StaticObservation {
  state: "present" | "missing" | "unknown" | "invalid" | "irrelevant" | "blocked" | "shadowed";
  target?: "package" | "script" | "make" | "reference" | "variable";
  name?: string;
  provider?: string;
  host?: string;
  approval?: boolean;
  constraint?: "outside" | "truncated" | "omitted" | "generated" | "conditional";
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
export interface Evidence {
  source: string;
  basis: "static" | "agent_observation" | "execution";
  fingerprint?: string;
  detail: string;
  line?: number;
  column?: number;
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
