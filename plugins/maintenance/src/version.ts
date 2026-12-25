import valid from 'semver/functions/valid.js';

// Release identity is the exact package version. Only CLI selectors may carry a tag prefix.
export function releaseVersionValid(version: string) {
  return valid(version) === version;
}

export function updateVersionValid(selector: string) {
  return releaseVersionValid(selector.replace(/^v/, ''));
}

export const releaseArchive = (target: string) => `wombat-${target}.tar.gz`;

export interface ReleaseAsset<T extends string = string> {
  target: T;
  archive: string;
  sha256: string;
  bytes: number;
}

export interface ReleaseIdentity {
  format: 1;
  version: string;
  source: string;
  sourceSha256: string;
}

export interface ReleaseSet<T extends string = string> extends ReleaseIdentity {
  assets: ReleaseAsset<T>[];
}

export interface ReleaseMetadata<T extends string = string> extends ReleaseIdentity {
  target: T;
  runtime: { name: 'node'; version: string };
}
