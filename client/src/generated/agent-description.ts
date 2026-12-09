/* Generated from TypeScript contracts. Run pnpm contracts:generate. */

export interface Description {
  inputSchema?: unknown;
  methodDescriptions: {
    [k: string]: string;
  };
  methods: string[];
  outputSchema?: unknown;
  outputVersion: number;
  runtimeVersion: string;
  selectedMethod?: string | null;
  stdinBytes: number;
  stdinTimeoutMs: number;
  stdoutBytes: number;
}
