/* Generated from TypeScript contracts. Run pnpm contracts:generate. */

export type Command =
  | {
      action: "suite_plan";
      project: string;
      agent: "codex" | "claude-code" | "dsh" | "antigravity";
      mode: "regression" | "model_upgrade" | "harness_pruning";
      effort?: string;
      speed?: "fast";
      reviewerAgent?: "codex" | "claude-code" | "dsh" | "antigravity";
      reviewerEffort?: string;
      reviewerSpeed?: "fast";
      reviewerModel?: string;
      repetitions?: 1 | 3 | 5;
      /**
       * @maxItems 64
       */
      caseSettings?: {
        caseId: string;
        repetitions?: 1 | 3 | 5;
        purpose?: "improve" | "preserve" | "observe";
        threshold?: number;
      }[];
      model?: string;
      baselineModel?: string;
      candidateModel?: string;
      changeId?: string;
      revision?: string;
      target?: string;
      /**
       * @maxItems 8
       */
      tags?: string[];
      suiteId?: string;
      /**
       * @maxItems 64
       */
      caseIds?: string[];
      trialTimeoutMs?: number;
      maxSessions?: number;
      timeoutMs?: number;
      effectiveScope?: "workspace" | "workspace+user";
      /**
       * @maxItems 8
       */
      userFiles?: string[];
    }
  | {
      action: "suite_run";
      project: string;
      suiteRunId: string;
      requestId: string;
      stepBudgetMs?: number;
    }
  | {
      action: "suite_resume";
      project: string;
      suiteRunId: string;
      requestId: string;
      stepBudgetMs?: number;
      continueToken?: string;
    }
  | {
      action: "suite_pause";
      project: string;
      suiteRunId: string;
      segmentId: string;
    }
  | {
      action: "suite_cancel";
      project: string;
      suiteRunId: string;
      segmentId: string;
    }
  | {
      action: "suite_stop";
      project: string;
      suiteRunId: string;
      segmentId: string;
    }
  | {
      action: "suite_status";
      project: string;
      suiteRunId: string;
    }
  | {
      action: "suite_summarize";
      project: string;
      suiteRunId: string;
      reduction: "mean" | "all";
    }
  | {
      action: "skill_evaluate";
      effort?: string;
      speed?: "fast";
      changeId: string;
      revision: string;
      agent: "codex" | "claude-code" | "dsh" | "antigravity";
      /**
       * @maxItems 32
       */
      files?: string[];
      model?: string;
      /**
       * @maxItems 24
       */
      cases?: {
        id: string;
        prompt: string;
        kind: "positive" | "negative" | "explicit";
        split?: "development" | "holdout";
      }[];
      descriptionOnly?: boolean;
      timeoutMs?: number;
    }
  | {
      action: "evaluation_plan";
      changeId: string;
      revision: string;
      /**
       * @minItems 1
       * @maxItems 7
       */
      companions?: string[];
      staticCheck?: {
        checkId: string;
        /**
         * @minItems 1
         * @maxItems 32
         */
        rules: string[];
      };
      operationId?: string;
      effectiveScope?: "workspace" | "workspace+user";
      /**
       * @maxItems 8
       */
      userFiles?: string[];
      taskKey?: string;
      /**
       * @minItems 1
       * @maxItems 4
       */
      lessons?: {
        lessonId: string;
        revision: string;
      }[];
      effort?: string;
      speed?: "fast";
      reviewerAgent?: "codex" | "claude-code" | "dsh" | "antigravity";
      reviewerEffort?: string;
      reviewerSpeed?: "fast";
      reviewerModel?: string;
      agent: "codex" | "claude-code" | "dsh" | "antigravity";
      model: string;
      prompt: string;
      /**
       * @maxItems 128
       */
      files?: string[];
      /**
       * @maxItems 16
       */
      requires?: string[];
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
      source?: {
        path: string;
        line?: number;
      };
      blind?: {
        path: string;
        /**
         * @minItems 1
         * @maxItems 4
         */
        dimensions: string[];
      };
      trialTimeoutMs?: number;
      runTimeoutMs?: number;
      maxSessions?: number;
      maxAttempts?: number;
      mode?: "compare" | "candidate";
      baseline?: {
        evaluationId: string;
        runId: string;
        trialId: string;
        assessmentId: string;
      };
    }
  | {
      action: "evaluation_plan";
      mode: "baseline";
      project: string;
      target: string;
      /**
       * @minItems 1
       * @maxItems 7
       */
      companions?: string[];
      staticCheck?: {
        checkId: string;
        /**
         * @minItems 1
         * @maxItems 32
         */
        rules: string[];
      };
      operationId?: string;
      effectiveScope?: "workspace" | "workspace+user";
      /**
       * @maxItems 8
       */
      userFiles?: string[];
      taskKey?: string;
      /**
       * @minItems 1
       * @maxItems 4
       */
      lessons?: {
        lessonId: string;
        revision: string;
      }[];
      effort?: string;
      speed?: "fast";
      reviewerAgent?: "codex" | "claude-code" | "dsh" | "antigravity";
      reviewerEffort?: string;
      reviewerSpeed?: "fast";
      reviewerModel?: string;
      agent: "codex" | "claude-code" | "dsh" | "antigravity";
      model: string;
      prompt: string;
      /**
       * @maxItems 128
       */
      files?: string[];
      /**
       * @maxItems 16
       */
      requires?: string[];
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
      source?: {
        path: string;
        line?: number;
      };
      blind?: {
        path: string;
        /**
         * @minItems 1
         * @maxItems 4
         */
        dimensions: string[];
      };
      trialTimeoutMs?: number;
      runTimeoutMs?: number;
      maxSessions?: number;
      maxAttempts?: number;
    }
  | {
      action: "evaluation_run";
      stepBudgetMs?: number;
      evaluationId: string;
      requestId: string;
    }
  | {
      action: "evaluation_resume";
      stepBudgetMs?: number;
      continueToken?: string;
      evaluationId: string;
      runId: string;
      requestId: string;
    }
  | {
      action: "evaluation_rerun";
      stepBudgetMs?: number;
      evaluationId: string;
      requestId: string;
    }
  | {
      action: "evaluation_assessment";
      reference: {
        evaluationId: string;
        runId: string;
        trialId: string;
        assessmentId: string;
      };
    }
  | {
      action: "evaluation_rescore";
      reference: {
        evaluationId: string;
        runId: string;
        trialId: string;
        assessmentId: string;
      };
      requestId: string;
    }
  | {
      action: "evaluation_pause";
      evaluationId: string;
      runId: string;
      segmentId: string;
    }
  | {
      action: "evaluation_cancel";
      evaluationId: string;
      runId: string;
      segmentId: string;
    }
  | {
      action: "evaluation_stop";
      evaluationId: string;
      runId: string;
      segmentId: string;
    }
  | {
      action: "evaluation_status";
      evaluationId: string;
      runId?: string;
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
    };
