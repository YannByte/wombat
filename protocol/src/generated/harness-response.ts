/* Generated from TypeScript contracts. Run pnpm contracts:generate. */

export type Response = CheckResult | ChangeResult | SkillEvaluation;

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
  origin: "check" | "skill";
  goal: string;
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
export interface SkillEvaluation {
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
   * @maxItems 8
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
  outcome:
    "correct_trigger" | "correct_non_trigger" | "missed_trigger" | "false_trigger" | "explicit_load" | "unconfirmed";
  evidence: "native_read" | "complete_observation" | "unavailable";
  threadId?: string;
  turnId?: string;
  itemId?: string;
  reason?: string;
}
