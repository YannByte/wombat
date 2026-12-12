/* Generated from TypeScript contracts. Run pnpm contracts:generate. */

/**
 * Task-oriented local command discovery. No runtime or source preparation.
 */
export interface Help {
  command: string;
  commands: string[];
  examples: HelpExample[];
  help: string;
  next: string[];
  outputVersion: number;
}
export interface HelpExample {
  command: string;
  task: string;
}
