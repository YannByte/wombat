import type {WorkspaceFiles,StoragePort} from '@wombat/runtime';

export interface AssetStoreFiles extends WorkspaceFiles {
  readLink?(file:string):string;
  names(directory:string):string[];
  createDirectory(directory:string):void;
  directoryIdentity(directory:string):string|undefined;
  removeDirectory(directory:string):void;
  removeFile(file:string):void;
  privateDirectory(directory:string):string;
  atomicWrite(file:string,contents:string|Uint8Array,mode:number,verify?:()=>void):void;
  writeNewFile(file:string,contents:string):void;
  publishImmutable(root:string,file:string,contents:Uint8Array|string):void;
  keepSnapshot(root:string,revision:string,name:string,contents:Uint8Array|string):void;
  syncDirectory(directory:string):void;
}
export type WorkspacePersistence=StoragePort<AssetStoreFiles>;
