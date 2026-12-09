/* Generated from Rust. Run pnpm contracts:generate. */

export type Request = {
  method: "harness";
  params: Request1;
};
export type Request1 =
  | {
      action: "plan";
      checks: Check[];
      files: string[];
      includeGlobalInstructions?: boolean;
      project: string;
      task: string;
    }
  | {
      action: "run";
      trialId: string;
    }
  | {
      action: "status";
      trialId: string;
    }
  | {
      action: "apply";
      revision: string;
      trialId: string;
    }
  | {
      action: "verify";
      trialId: string;
    }
  | {
      action: "undo";
      revision: string;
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
