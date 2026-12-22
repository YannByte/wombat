/* Generated from TypeScript contracts. Run pnpm contracts:generate. */

export type Command =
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
    };
