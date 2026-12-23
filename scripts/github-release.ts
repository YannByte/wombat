import type {NativeTarget} from './native-platforms.ts';

export const releaseNodeVersion = '26.4.0';

export interface GitHubReleaseAsset {
  target: NativeTarget;
  archive: string;
  sha256: string;
  bytes: number;
}

export interface GitHubReleaseMetadata {
  format: 1;
  version: string;
  source: string;
  sourceSha256: string;
  target: NativeTarget;
  runtime: { name: 'node'; version: string };
}

export interface GitHubReleaseSet {
  format: 1;
  version: string;
  source: string;
  sourceSha256: string;
  candidateOnly: boolean;
  targets: NativeTarget[];
  assets: GitHubReleaseAsset[];
  codex: GitHubReleaseAsset[];
}

export function releaseArchive(target: NativeTarget): string {
  return `wombat-${target}.tar.gz`;
}

export function codexArchive(target: NativeTarget): string {
  return `wombat-codex-${target}.tar.gz`;
}

export function allArchives(set: Pick<GitHubReleaseSet, 'assets' | 'codex'>): GitHubReleaseAsset[] {
  return [...set.assets, ...set.codex];
}
