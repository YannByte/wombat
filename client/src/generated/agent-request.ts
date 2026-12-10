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
      action: "change_review";
      changeId: string;
    }
  | {
      action: "change_apply";
      changeId: string;
      revision: string;
    }
  | {
      action: "change_undo";
      receiptId: string;
    }
  | {
      action: "trial_plan";
      checks: Check[];
      files: string[];
      includeGlobalInstructions?: boolean;
      project: string;
      task: string;
      configurationHost?: "codex" | "claude-code";
      executionHost?: "codex" | "claude-code";
    }
  | {
      action: "trial_run";
      trialId: string;
    }
  | {
      action: "trial_status";
      trialId: string;
    }
  | {
      action: "trial_verify";
      trialId: string;
    };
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
