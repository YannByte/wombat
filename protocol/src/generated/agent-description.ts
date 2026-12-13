/* Generated from TypeScript contracts. Run pnpm contracts:generate. */

export interface Description {
  operations: {
    name: string;
    description: string;
    input: string;
    output: string;
    /**
     * @minItems 1
     */
    effects: ("read" | "model" | "execute" | "asset" | "write" | "export")[];
  }[];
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
