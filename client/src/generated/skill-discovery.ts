/* Generated from TypeScript contracts. Run pnpm contracts:generate. */

export type DiscoveryStatus = "available" | "ambiguous" | "disabled" | "missing" | "unavailable" | "selection_changed";

export interface Discovery {
  errorCode?: string | null;
  instances: Instance[];
  /**
   * @maxItems 32
   */
  parseErrorPaths?: string[];
  status: DiscoveryStatus;
}
export interface Instance {
  enabled: boolean;
  name: string;
  path: string;
}
