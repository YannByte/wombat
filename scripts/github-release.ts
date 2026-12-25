import type {NativeTarget} from './native-platforms.ts';

export const releaseNodeVersion = '26.4.0';

import type {ReleaseAsset, ReleaseMetadata, ReleaseSet} from '../plugins/maintenance/src/version.ts';
// Keep the bootstrap path free of runtime imports outside scripts/.
export const releaseArchive = (target:NativeTarget) => 'wombat-'+target+'.tar.gz';

export type GitHubReleaseAsset = ReleaseAsset<NativeTarget>;
export type GitHubReleaseMetadata = ReleaseMetadata<NativeTarget>;
export interface GitHubReleaseSet extends ReleaseSet<NativeTarget> {
  candidateOnly: boolean;
  targets: NativeTarget[];
}
