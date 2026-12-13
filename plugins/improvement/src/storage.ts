import type {WorkspaceAccess,Probe,StoragePort} from '@wombat/runtime';

export type ImprovementStorage=StoragePort<WorkspaceAccess & {probe:Probe}>;
