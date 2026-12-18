/* Generated from TypeScript contracts. Run pnpm contracts:generate. */

export type Status = "pass" | "warning" | "fail";

export interface Response {
  outputVersion: 3;
  action: "doctor";
  status: Status;
  version: string;
  scannedSources: false;
  networkUsed: false;
  /**
   * @minItems 3
   * @maxItems 3
   */
  checks: {
    id: "installation" | "path" | "runtime";
    status: Status;
    message: string;
    repair?: string;
  }[];
}
