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
      action: "case_save";
      project: string;
      title: string;
      target?: string;
      caseType?: "task" | "skill_trigger";
      /**
       * @maxItems 8
       */
      tags?: string[];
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
            kind: "command";
            command: string;
          }
        | {
            id: string;
            purpose: "improve" | "preserve";
            kind: "artifact";
            path: string;
            expectedSha256?: string;
          }
        | {
            id: string;
            purpose: "improve" | "preserve";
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
      fromEvaluationId?: string;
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
            kind: "command";
            command: string;
          }
        | {
            id: string;
            purpose: "improve" | "preserve";
            kind: "artifact";
            path: string;
            expectedSha256?: string;
          }
        | {
            id: string;
            purpose: "improve" | "preserve";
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
      confirmed: true;
      redacted: {
        target: string;
        title: string;
        caseType: "task" | "skill_trigger";
        /**
         * @maxItems 8
         */
        tags?: string[];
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
              kind: "command";
              command: string;
            }
          | {
              id: string;
              purpose: "improve" | "preserve";
              kind: "artifact";
              path: string;
              expectedSha256?: string;
            }
          | {
              id: string;
              purpose: "improve" | "preserve";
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
      host: "codex" | "claude-code" | "dsh";
      model: string;
      target: string;
      mode: "from_correction" | "from_skill";
      source?: {
        path: string;
        line?: number;
      };
      fromEvaluationId?: string;
      /**
       * @maxItems 4
       */
      neighbors?: string[];
    }
  | {
      action: "suite_plan";
      project: string;
      host: "codex" | "claude-code" | "dsh";
      mode: "regression" | "model_upgrade" | "harness_pruning";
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
      /**
       * @maxItems 64
       */
      caseIds?: string[];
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
    }
  | {
      action: "suite_resume";
      project: string;
      suiteRunId: string;
      requestId: string;
    }
  | {
      action: "suite_status";
      project: string;
      suiteRunId: string;
    }
  | {
      action: "report_render";
      project: string;
      evaluationId?: string;
      runId?: string;
      changeId?: string;
      revision?: string;
      skillEvaluationId?: string;
      suiteRunId?: string;
      baseline?: {
        evaluationId: string;
        runId: string;
        trialId: string;
      };
    }
  | {
      action: "agent_step";
      project: string;
      sessionId?: string;
      host: "codex" | "claude-code" | "dsh";
      model?: string;
      input?: string;
      approveGateId?: string;
      rejectGateId?: string;
      continueToken?: string;
      branchFrom?: string;
      stepBudgetMs?: number;
    }
  | {
      action: "agent_status";
      project: string;
      sessionId: string;
    }
  | {
      action: "agent_sessions";
      project: string;
    }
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
      verification?: {
        evaluationId: string;
        runId: string;
        trialId: string;
      };
    }
  | {
      action: "change_apply";
      changeId: string;
      revision: string;
      activationVersion: number;
      verification?: {
        evaluationId: string;
        runId: string;
        trialId: string;
      };
    }
  | {
      action: "change_undo";
      receiptId: string;
    }
  | {
      action: "change_recheck";
      receiptId: string;
    }
  | {
      action: "lesson_propose";
      project: string;
      host: "codex" | "claude-code" | "dsh";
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
            kind: "command";
            command: string;
          }
        | {
            id: string;
            purpose: "improve" | "preserve";
            kind: "artifact";
            path: string;
            expectedSha256?: string;
          }
        | {
            id: string;
            purpose: "improve" | "preserve";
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
      project: string;
      host: "codex" | "claude-code" | "dsh";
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
            kind: "command";
            command: string;
          }
        | {
            id: string;
            purpose: "improve" | "preserve";
            kind: "artifact";
            path: string;
            expectedSha256?: string;
          }
        | {
            id: string;
            purpose: "improve" | "preserve";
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
      lesson: {
        lessonId: string;
        revision: string;
      };
    }
  | {
      action: "lesson_query";
      project: string;
      host: "codex" | "claude-code" | "dsh";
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
      };
      treatment: {
        evaluationId: string;
        runId: string;
        trialId: string;
      };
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
      host: "codex" | "claude-code" | "dsh";
      model: string;
      prompt: string;
      /**
       * @maxItems 32
       */
      files?: string[];
      /**
       * @minItems 1
       * @maxItems 8
       */
      criteria: (
        | {
            id: string;
            purpose: "improve" | "preserve";
            kind: "command";
            command: string;
          }
        | {
            id: string;
            purpose: "improve" | "preserve";
            kind: "artifact";
            path: string;
            expectedSha256?: string;
          }
        | {
            id: string;
            purpose: "improve" | "preserve";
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
      maxAttempts?: number;
      mode?: "compare" | "candidate";
      baseline?: {
        evaluationId: string;
        runId: string;
        trialId: string;
      };
    }
  | {
      action: "evaluation_plan";
      mode: "baseline";
      project: string;
      target: string;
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
      host: "codex" | "claude-code" | "dsh";
      model: string;
      prompt: string;
      /**
       * @maxItems 32
       */
      files?: string[];
      /**
       * @minItems 1
       * @maxItems 8
       */
      criteria: (
        | {
            id: string;
            purpose: "improve" | "preserve";
            kind: "command";
            command: string;
          }
        | {
            id: string;
            purpose: "improve" | "preserve";
            kind: "artifact";
            path: string;
            expectedSha256?: string;
          }
        | {
            id: string;
            purpose: "improve" | "preserve";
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
      maxAttempts?: number;
      exploration?: {
        goal: string;
        preserve: string;
        /**
         * @minItems 1
         * @maxItems 2
         */
        directions: ("invariant" | "domain-specific")[];
        maxRounds: number;
        maxSessions: number;
        timeoutMs: number;
      };
    }
  | {
      action: "exploration_run";
      baseline: {
        evaluationId: string;
        runId: string;
        trialId: string;
      };
      requestId: string;
      startFrom?: {
        evaluationId: string;
        runId: string;
        trialId: string;
      };
      reason?: string;
    }
  | {
      action: "exploration_status";
      baseline: {
        evaluationId: string;
        runId: string;
        trialId: string;
      };
    }
  | {
      action: "reflection";
      verification: {
        evaluationId: string;
        runId: string;
        trialId: string;
      };
      feedback?: string;
      /**
       * @maxItems 14
       */
      alternatives?: {
        evaluationId: string;
        runId: string;
        trialId: string;
      }[];
    }
  | {
      action: "reflection_review";
      reflectionId: string;
    }
  | {
      action: "reflection";
      project: string;
      source: {
        path: string;
        line?: number;
      };
      host: "codex" | "claude-code" | "dsh";
      model: string;
    }
  | {
      action: "evaluation_run";
      evaluationId: string;
      requestId: string;
    }
  | {
      action: "evaluation_resume";
      evaluationId: string;
      runId: string;
      requestId: string;
    }
  | {
      action: "evaluation_rerun";
      evaluationId: string;
      requestId: string;
    }
  | {
      action: "evaluation_status";
      evaluationId: string;
      runId?: string;
    };
