/* Generated from TypeScript contracts. Run pnpm contracts:generate. */

export type DiscoveryStatus = "available" | "ambiguous" | "disabled" | "missing" | "unavailable" | "selection_changed";
export type InstallationStatus = "pass" | "warning" | "fail";
export type RuntimeStatus = "compatible" | "incompatible" | "modified" | "unavailable" | "unmanaged";

export interface Response {
  checkedAt: string;
  discovery: Discovery;
  errorCodes: string[];
  installationChecks?: InstallationCheck[];
  marketplacePath?: string | null;
  nativeVersion?: string | null;
  outputVersion: number;
  project: string;
  runtimeCapabilities: string[];
  runtimeChecks?: RuntimeCheck[];
  /**
   * Installed CLI bundle identity, separate from the native Codex version.
   */
  runtimeVersion?: string | null;
}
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
export interface InstallationCheck {
  id: string;
  message: string;
  repair?: string | null;
  status: InstallationStatus;
}
export interface RuntimeCheck {
  errorCode?: string | null;
  missingCapabilities: string[];
  path: string;
  pluginVersion?: string | null;
  requiredCapabilities: string[];
  skillContentHash?: string | null;
  status: RuntimeStatus;
}
