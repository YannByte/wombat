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
    }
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
      action: "improvement_status";
      project: string;
      explorationId: string;
      includeUsage?: boolean;
    }
  | {
      action: "improvement_stop";
      project: string;
      explorationId: string;
      segmentId: string;
    }
  | {
      action: "improvement_start";
      project: string;
      proposal: {
        agent: "codex" | "claude-code" | "dsh" | "antigravity";
        target: string;
        /**
         * @minItems 1
         * @maxItems 8
         */
        paths?: string[];
        goal: string;
        preserve: string;
        taskId?: string;
        source?: {
          path: string;
          line?: number;
        };
        /**
         * @minItems 1
         * @maxItems 8
         */
        findings?: {
          checkId: string;
          findingId: string;
        }[];
        issue?: {
          diagnosisId: string;
          issueId: string;
        };
        options: {
          [k: string]: string | string[];
        };
        improverSource: "current" | "isolated";
        improverAgent?: "codex" | "claude-code" | "dsh" | "antigravity";
        improverModel?: string;
        improverEffort?: string;
        improverSpeed?: "fast";
        timeoutMs?: number;
        maxSessions?: number;
        requestId: string;
      };
    }
  | {
      action: "improvement_start";
      stepBudgetMs?: number;
      timeoutMs?: number;
      project: string;
      checkId: string;
      findingId: string;
    }
  | {
      action: "improvement_resume";
      project: string;
      explorationId: string;
      segmentId: string;
      stepBudgetMs?: number;
      continueToken?: string;
      handoffId?: string;
      result?: {
        [k: string]: unknown;
      };
    }
  | {
      action: "improvement_plan";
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
      exploration: {
        reuse?: string;
        reuseBaseline?: {
          evaluationId: string;
          runId: string;
          trialId: string;
          assessmentId: string;
        };
        options?: {
          [k: string]: string | string[];
        };
        /**
         * @maxItems 16
         */
        currentRoles?: string[];
        steps?: number;
        /**
         * @minItems 1
         * @maxItems 8
         */
        findings?: {
          checkId: string;
          findingId: string;
        }[];
        issue?: {
          diagnosisId: string;
          issueId: string;
        };
        deliveryChecks?: string;
        improverAgent?: "codex" | "claude-code" | "dsh" | "antigravity";
        improverEffort?: string;
        improverSpeed?: "fast";
        improverSource?: "current" | "isolated";
        maxConcurrency?: number;
        improverModel?: string;
        goal: string;
        preserve: string;
        maxSessions: number;
        timeoutMs: number;
      };
    }
  | {
      action: "improvement_plan";
      project: string;
      caseId: string;
      revision: string;
      /**
       * @minItems 1
       * @maxItems 8
       */
      paths?: string[];
      /**
       * @minItems 1
       * @maxItems 8
       */
      findings?: {
        checkId: string;
        findingId: string;
      }[];
      issue?: {
        diagnosisId: string;
        issueId: string;
      };
      staticCheck?: {
        checkId: string;
        /**
         * @minItems 1
         * @maxItems 32
         */
        rules: string[];
      };
      goal: string;
      agent: "codex" | "claude-code" | "dsh" | "antigravity";
      model: string;
      effort?: string;
      speed?: "fast";
      reviewerAgent?: "codex" | "claude-code" | "dsh" | "antigravity";
      reviewerEffort?: string;
      reviewerSpeed?: "fast";
      reviewerModel?: string;
      taskKey?: string;
      /**
       * @minItems 1
       * @maxItems 4
       */
      lessons?: {
        lessonId: string;
        revision: string;
      }[];
      trialTimeoutMs?: number;
      improverAgent?: "codex" | "claude-code" | "dsh" | "antigravity";
      improverEffort?: string;
      improverSpeed?: "fast";
      improverSource?: "current" | "isolated";
      improverModel?: string;
      reuse?: string;
      reuseBaseline?: {
        evaluationId: string;
        runId: string;
        trialId: string;
        assessmentId: string;
      };
      options?: {
        [k: string]: string | string[];
      };
      /**
       * @maxItems 16
       */
      currentRoles?: string[];
      steps?: number;
      maxSessions?: number;
      timeoutMs?: number;
    }
  | {
      action: "improvement_start";
      planId?: string;
      stepBudgetMs?: number;
      baseline: {
        evaluationId: string;
        runId: string;
        trialId: string;
        assessmentId: string;
      };
      requestId: string;
    }
  | {
      action: "exploration_submit";
      planId?: string;
      project: string;
      stepBudgetMs?: number;
      baseline: {
        evaluationId: string;
        runId: string;
        trialId: string;
        assessmentId: string;
      };
      handoffId: string;
      role: string;
      result: {
        [k: string]: unknown;
      };
    }
  | {
      action: "exploration_pause";
      planId?: string;
      baseline: {
        evaluationId: string;
        runId: string;
        trialId: string;
        assessmentId: string;
      };
      segmentId: string;
    }
  | {
      action: "exploration_cancel";
      planId?: string;
      baseline: {
        evaluationId: string;
        runId: string;
        trialId: string;
        assessmentId: string;
      };
      segmentId: string;
    }
  | {
      action: "exploration_stop";
      planId?: string;
      baseline: {
        evaluationId: string;
        runId: string;
        trialId: string;
        assessmentId: string;
      };
      segmentId: string;
    }
  | {
      action: "exploration_status";
      planId?: string;
      baseline: {
        evaluationId: string;
        runId: string;
        trialId: string;
        assessmentId: string;
      };
    }
  | {
      action: "reflection";
      planId?: string;
      baseline: {
        evaluationId: string;
        runId: string;
        trialId: string;
        assessmentId: string;
      };
      /**
       * @minItems 1
       * @maxItems 15
       */
      attemptIds: string[];
      handoff?: "current";
      suggestion?:
        | {
            cue: string;
            practice: string;
            observation: string;
            evidence: string;
            hypothesis: string;
            nextTest: string;
            limitation: string;
          }
        | {
            noEntry: string;
            /**
             * @maxItems 64
             */
            edits?: {
              line: number;
              evidence: string;
              delta: string;
              limitation: string;
            }[];
          };
      feedback?: string;
      reflectorAgent?: "codex" | "claude-code" | "dsh" | "antigravity";
      reflectorModel?: string;
      reflectorEffort?: string;
      reflectorSpeed?: "fast";
    }
  | {
      action: "reflection";
      handoff?: "current";
      suggestion?:
        | {
            cue: string;
            practice: string;
            observation: string;
            evidence: string;
            hypothesis: string;
            nextTest: string;
            limitation: string;
          }
        | {
            noEntry: string;
            /**
             * @maxItems 64
             */
            edits?: {
              line: number;
              evidence: string;
              delta: string;
              limitation: string;
            }[];
          };
      verification: {
        evaluationId: string;
        runId: string;
        trialId: string;
        assessmentId: string;
      };
      reflectorAgent?: "codex" | "claude-code" | "dsh" | "antigravity";
      reflectorModel?: string;
      reflectorEffort?: string;
      reflectorSpeed?: "fast";
      feedback?: string;
      /**
       * @maxItems 14
       */
      alternatives?: {
        evaluationId: string;
        runId: string;
        trialId: string;
        assessmentId: string;
      }[];
    }
  | {
      action: "reflection_review";
      reflectionId: string;
    }
  | {
      action: "reflection";
      handoff?: "current";
      suggestion?:
        | {
            cue: string;
            practice: string;
            observation: string;
            evidence: string;
            hypothesis: string;
            nextTest: string;
            limitation: string;
          }
        | {
            noEntry: string;
            /**
             * @maxItems 64
             */
            edits?: {
              line: number;
              evidence: string;
              delta: string;
              limitation: string;
            }[];
          };
      project: string;
      source: {
        path: string;
        line?: number;
      };
      agent: "codex" | "claude-code" | "dsh" | "antigravity";
      model?: string;
      effort?: string;
      speed?: "fast";
    }
  | {
      action: "agent_list";
    }
  | {
      action: "model_list";
      agent: "codex" | "claude-code" | "dsh" | "antigravity";
    };
