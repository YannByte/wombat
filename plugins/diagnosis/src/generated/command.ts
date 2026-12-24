/* Generated from TypeScript contracts. Run pnpm contracts:generate. */

export type Command =
  | {
      action: "diagnose";
      project: string;
      cwd?: string;
      /**
       * @maxItems 8
       */
      configurationAgents?: ("codex" | "claude-code" | "dsh" | "antigravity")[];
      agentVersions?: {
        codex?: string;
        "claude-code"?: string;
        dsh?: string;
        antigravity?: string;
      };
      /**
       * @maxItems 16
       */
      requiredInstructions?: string[];
      /**
       * @maxItems 32
       */
      generatedTargets?: string[];
      /**
       * @maxItems 16
       */
      sourceSkillRoots?: string[];
      /**
       * @maxItems 10
       */
      rules?: string[];
      evidenceFile?: string;
      task?: {
        hook?: string;
        requiredOperation?: string;
        permissionLimit?: string;
      };
      candidate?: {
        changeId: string;
        revision: string;
      };
      history?: string;
      receiptId?: string;
      /**
       * @minItems 1
       * @maxItems 64
       */
      sourceRefs?: string[];
      model?: string;
      maxSessions?: number;
      mode?: "selective" | "full";
      maxTurns?: number;
      timeoutMs?: number;
      maxTokens?: number;
      taskTokens?: number;
    }
  | {
      action: "diagnosis_issues";
      project: string;
      diagnosisId: string;
      cursor?: string;
    }
  | {
      action: "diagnosis_show";
      project: string;
      diagnosisId: string;
      issueId: string;
      cursor?: string;
    }
  | {
      action: "diagnosis_draft";
      project: string;
      diagnosisId: string;
      issueId: string;
    }
  | {
      action: "diagnosis_recheck";
      project: string;
      diagnosisId: string;
      issueId?: string;
    }
  | {
      action: "check";
      project: string;
      cwd?: string;
      /**
       * @maxItems 8
       */
      configurationAgents?: ("codex" | "claude-code" | "dsh" | "antigravity")[];
      agentVersions?: {
        codex?: string;
        "claude-code"?: string;
        dsh?: string;
        antigravity?: string;
      };
      /**
       * @maxItems 16
       */
      requiredInstructions?: string[];
      /**
       * @maxItems 32
       */
      generatedTargets?: string[];
      /**
       * @maxItems 16
       */
      sourceSkillRoots?: string[];
      /**
       * @maxItems 10
       */
      rules?: string[];
      evidenceFile?: string;
      task?: {
        hook?: string;
        requiredOperation?: string;
        permissionLimit?: string;
      };
      candidate?: {
        changeId: string;
        revision: string;
      };
    }
  | {
      action: "recheck";
      project: string;
      checkId: string;
      findingId?: string;
    }
  | {
      action: "check_findings";
      project: string;
      checkId: string;
      findingId?: string;
      path?: string;
      rule?: string;
      status?: "passed" | "issue" | "unconfirmed" | "not_applicable";
    };
