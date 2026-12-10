/* Generated from TypeScript contracts. Run pnpm contracts:generate. */

export type Response = TrialResult | CheckResult | ChangeResult;
export type Phase = "planned" | "running" | "incomplete" | "complete";
export type Check =
  | {
      command: string;
      id: string;
      kind: "command";
    }
  | {
      equals: string;
      id: string;
      kind: "file";
      path: string;
    };
export type Recommendation = "review_composed" | "keep_baseline";

export interface TrialResult {
  directory: string;
  failedStage?: string | null;
  failure?: string | null;
  loaded: boolean;
  original: string;
  outcome?: Outcome | null;
  outputVersion: 2;
  phase: Phase;
  plan: Plan;
  recommendation?: Recommendation | null;
  revision?: string | null;
  trialId: string;
  changeId?: string;
  kind: "trial";
}
export interface Outcome {
  candidate: string;
  model: string;
  rationale: string;
  report: string;
  stages: Stage[];
}
export interface Stage {
  checks: Observation[];
  stage: string;
}
export interface Observation {
  id: string;
  passed: boolean;
}
export interface Plan {
  checks: Check[];
  editorialSessions: number;
  executions: number;
  globalInstructionSources: Input[];
  includeGlobalInstructions: boolean;
  inputs: Input[];
  originalSha256: string;
  project: string;
  target: string;
  task: string;
  turnTimeoutSeconds: number;
  configurationHost: "codex" | "claude-code";
  executionHost: "codex" | "claude-code";
  hostVersion: string;
}
export interface Input {
  path: string;
  sha256: string;
}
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
  outputVersion: 2;
  kind: "change";
  changeId: string;
  revision: string;
  project: string;
  path: string;
  origin: "check" | "trial" | "skill";
  beforeHash: string;
  afterHash: string;
  diff: string;
  status: "proposed" | "applied" | "undone";
  receiptId?: string;
}
