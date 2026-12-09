/* Generated from TypeScript contracts. Run pnpm contracts:generate. */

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

export interface Response {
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
