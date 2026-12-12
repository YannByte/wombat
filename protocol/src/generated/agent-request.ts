/* Generated from TypeScript contracts. Run pnpm contracts:generate. */

/**
 * Check workspace configuration, compare a task, or review and apply a change.
 */
export type Request = {
  method: "harness";
  params: Request1;
};
export type Request1 =
  | {
      action: "check";
      project: string;
      cwd?: string;
      /**
       * @maxItems 3
       */
      configurationHosts?: ("codex" | "claude-code" | "dsh")[];
      hostVersions?: {
        codex?: string;
        "claude-code"?: string;
        dsh?: string;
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
    }
  | {
      action: "recheck";
      checkId: string;
      findingId?: string;
    }
  | {
      action: "check_findings";
      checkId: string;
      findingId?: string;
      path?: string;
      rule?: string;
      status?: "pass" | "issue" | "unconfirmed" | "not_applicable";
    }
  | {
      action: "propose";
      project: string;
      path: string;
      expectedSha256: string | null;
      content: string;
      goal: string;
    }
  | {
      action: "propose";
      changeId: string;
      activationVersion: number;
      content: string;
    }
  | {
      action: "change_review";
      changeId: string;
      revision?: string;
    }
  | {
      action: "change_reselect";
      changeId: string;
      revision: string;
      activationVersion: number;
      reason: string;
      requestId: string;
    }
  | {
      action: "change_apply";
      changeId: string;
      revision: string;
      activationVersion: number;
    }
  | {
      action: "change_undo";
      receiptId: string;
    }
  | {
      action: "skill_evaluate";
      changeId: string;
      revision: string;
      host: "codex" | "claude-code" | "dsh";
      /**
       * @maxItems 32
       */
      files?: string[];
      model?: string;
      /**
       * @maxItems 8
       */
      cases?: {
        id: string;
        prompt: string;
        kind: "positive" | "negative" | "explicit";
        split?: "development" | "holdout";
      }[];
      descriptionOnly?: boolean;
      timeoutMs?: number;
    };
