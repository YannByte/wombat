import type {Host} from '../domain/workspace-inventory.js';


// An explicit, host-owned record reference. No current-session inference or history search.
export interface TaskSource {
  resolve(project:string, reference:string, signal:AbortSignal):Promise<{
    project:string;
    host:Host;
    reference:string;
    prompt:string;
    trace:Uint8Array;
    gaps:readonly string[];
  }>;
}
