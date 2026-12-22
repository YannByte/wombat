/* Generated from TypeScript contracts. Run pnpm contracts:generate. */

export type Model = RunState | AgentId | RoleAttempt;
export type AgentId = "codex" | "claude-code" | "dsh" | "antigravity";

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
