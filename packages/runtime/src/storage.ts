import type {Lease} from './services/worker-lease.js';

type Workspace = { project:string; workspaceId:string; root:string };
export type RecordStore = {
  ids(kind:string):string[];
  read(kind:string,id:string): {value:unknown;version:number} | undefined;
  save(kind:string,id:string,value:unknown,expected:number):number;
};

export interface WorkspaceAccess {
  projectRoot(input:string):string;
  assertDataOutside(project:string,area:string):void;
  workspaceRecordId(project:string):string;
  open(project:string):Workspace;
  locate(id:string):Workspace|undefined;
  lock<T>(project:string,work:()=>T,wait?:boolean):T;
}

type FileInfo = {size:number;mode:number;dev:number;ino:number;isFile():boolean;isDirectory():boolean;isSymbolicLink():boolean};
export interface Inventory {
  readRegular(file:string,limit:number):{text:string;mode:number};
  canonical(file:string):string;
  stat(file:string):FileInfo;
  stat(file:string,options:{throwIfNoEntry:false}):FileInfo|undefined;
  entries(directory:string):Iterable<{name:string;isDirectory():boolean;isFile():boolean}>;
}
export interface WorkspaceFiles extends WorkspaceAccess, Inventory {
  readRegularBytes(file:string,limit:number):{bytes:Buffer;mode:number};
}

export type Probe = <T>(work:(home:string,workspace:string)=>Promise<T>)=>Promise<T>;
export interface StoragePort<F extends WorkspaceAccess=WorkspaceAccess> {
  <T>(workspace:Workspace,work:(store:RecordStore)=>T):T;
  readonly files:F;
  readonly leases:{
    acquire(project:string,previousElapsed:number,timeoutMs:number):Lease;
    live(project:string,lease:Lease):boolean;
    release(lease:Lease):void;
  };
}
