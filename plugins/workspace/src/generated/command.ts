/* Generated from TypeScript contracts. Run pnpm contracts:generate. */

export type Command =
  | {
      action: "task_list";
      project: string;
    }
  | {
      action: "lesson_list";
      project: string;
    }
  | {
      action: "suite_create";
      project: string;
      suiteId: string;
      /**
       * @maxItems 64
       */
      caseIds: string[];
    }
  | {
      action: "task_resolve";
      project: string;
      prompt: string;
      agent?: "codex" | "claude-code" | "dsh" | "antigravity";
      /**
       * @maxItems 32
       */
      materials: {
        path: string;
        role: "input" | "trace" | "delivery" | "correction";
        sha256: string;
        retain: boolean;
      }[];
    }
  | {
      action: "task_resolve";
      project: string;
      sourceRef: string;
      agent: "codex" | "claude-code" | "dsh" | "antigravity";
      /**
       * @maxItems 0
       */
      materials: {
        path: string;
        role: "input" | "trace" | "delivery" | "correction";
        sha256: string;
        retain: boolean;
      }[];
    }
  | {
      action: "task_read";
      project: string;
      taskId: string;
      artifactId?: string;
    }
  | {
      action: "case_save";
      project: string;
      title: string;
      target?: string;
      caseType?: "task" | "skill_trigger";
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
      fromTaskId?: string;
      fromEvaluationId?: string;
      fromRunId?: string;
      fromSkillEvaluationId?: string;
      source?: {
        path: string;
        line?: number;
      };
      origin?: "manual" | "draft" | "correction";
    }
  | {
      action: "case_get";
      project: string;
      caseId: string;
    }
  | {
      action: "case_list";
      project: string;
      target?: string;
      /**
       * @maxItems 8
       */
      tags?: string[];
      caseType?: "task" | "skill_trigger";
      status?: "active" | "archived";
    }
  | {
      action: "case_update";
      project: string;
      caseId: string;
      revision: string;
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
      title?: string;
      /**
       * @maxItems 8
       */
      tags?: string[];
      target?: string;
    }
  | {
      action: "case_archive";
      project: string;
      caseId: string;
      revision: string;
    }
  | {
      action: "case_refresh";
      project: string;
      caseId: string;
      revision: string;
      inputMode?: "workspace_ref" | "frozen_fixture";
    }
  | {
      action: "case_export";
      project: string;
      caseId: string;
      revision: string;
      destination: string;
      redacted: {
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
    }
  | {
      action: "case_draft";
      project: string;
      agent: "codex" | "claude-code" | "dsh" | "antigravity";
      model: string;
      effort?: string;
      speed?: "fast";
      target: string;
      mode: "from_correction" | "from_skill";
      source?: {
        path: string;
        line?: number;
      };
      fromEvaluationId?: string;
      fromRunId?: string;
      /**
       * @maxItems 4
       */
      neighbors?: string[];
    }
  | {
      action: "propose";
      operationId?: string;
      project: string;
      path: string;
      expectedSha256: string | null;
      content: string;
      goal: string;
      /**
       * @maxItems 7
       */
      additionalFiles?: {
        path: string;
        expectedSha256: string | null;
        content: string;
      }[];
    }
  | {
      action: "propose";
      operationId?: string;
      project: string;
      changeId: string;
      activationVersion: number;
      content: string;
    }
  | {
      action: "change_review";
      project: string;
      changeId: string;
      revision?: string;
    }
  | {
      action: "change_reselect";
      project: string;
      changeId: string;
      revision: string;
      activationVersion: number;
      reason: string;
      requestId: string;
      verification?: {
        evaluationId: string;
        runId: string;
        trialId: string;
        assessmentId: string;
      };
    }
  | {
      action: "change_apply";
      project: string;
      changeId: string;
      revision: string;
      activationVersion: number;
      reviewedTreeSha256?: string;
      verification?: {
        evaluationId: string;
        runId: string;
        trialId: string;
        assessmentId: string;
      };
    }
  | {
      action: "change_undo";
      project: string;
      receiptId: string;
    }
  | {
      action: "change_recheck";
      project: string;
      receiptId: string;
    }
  | {
      action: "lesson_propose";
      operationId?: string;
      project: string;
      agent: "codex" | "claude-code" | "dsh" | "antigravity";
      target: string;
      taskKey: string;
      reflectionId?: string;
      practice: string;
      counterexample: string;
      invalidWhen: string;
      topic: string;
      /**
       * @maxItems 8
       */
      dependencies?: string[];
      criterion?:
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
          };
      previous?: {
        lessonId: string;
        revision: string;
      };
      source: {
        path: string;
        line?: number;
      };
    }
  | {
      action: "lesson_propose";
      operationId?: string;
      project: string;
      agent: "codex" | "claude-code" | "dsh" | "antigravity";
      target: string;
      taskKey: string;
      reflectionId?: string;
      practice: string;
      counterexample: string;
      invalidWhen: string;
      topic: string;
      /**
       * @maxItems 8
       */
      dependencies?: string[];
      criterion?:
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
          };
      previous?: {
        lessonId: string;
        revision: string;
      };
      verification: {
        evaluationId: string;
        runId: string;
        trialId: string;
        assessmentId: string;
      };
      criterionId: string;
    }
  | {
      action: "lesson_confirm";
      project: string;
      lesson: {
        lessonId: string;
        revision: string;
      };
    }
  | {
      action: "lesson_suspend";
      project: string;
      lesson: {
        lessonId: string;
        revision: string;
      };
      reason: string;
    }
  | {
      action: "lesson_review";
      project: string;
      application?: {
        agent: "codex" | "claude-code" | "dsh" | "antigravity";
        model: string;
        target: string;
        taskKey: string;
        content: string;
      };
      lesson: {
        lessonId: string;
        revision?: string;
      };
    }
  | {
      action: "lesson_query";
      project: string;
      agent: "codex" | "claude-code" | "dsh" | "antigravity";
      target: string;
      taskKey: string;
      basis?: "convention" | "observation" | "holdout";
    }
  | {
      action: "lesson_holdout";
      project: string;
      lesson: {
        lessonId: string;
        revision: string;
      };
      control: {
        evaluationId: string;
        runId: string;
        trialId: string;
        assessmentId: string;
      };
      treatment: {
        evaluationId: string;
        runId: string;
        trialId: string;
        assessmentId: string;
      };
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
    };
