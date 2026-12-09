/* Generated from Rust. Run pnpm contracts:generate. */

export type Recovery = "read_schema" | "narrow_query" | "check_setup" | "inspect_state" | "none";

export interface ErrorOutput {
  error: Error;
  outputVersion: number;
}
export interface Error {
  code: string;
  details?: InputErrorDetails | null;
  message: string;
  recovery: Recovery;
}
export interface InputErrorDetails {
  /**
   * @maxItems 4
   */
  fields:
    | []
    | [InputErrorField]
    | [InputErrorField, InputErrorField]
    | [InputErrorField, InputErrorField, InputErrorField]
    | [InputErrorField, InputErrorField, InputErrorField, InputErrorField];
  schemaCommand: string;
}
export interface InputErrorField {
  path: string;
  reason: string;
}
