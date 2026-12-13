import { localStorage } from '@wombat/storage';
import { approvalProvider, type ApprovalScope, digest, storageError, type StoragePort, type RecordStore } from '@wombat/runtime';
import { CoreError, type ApprovalResult } from '@wombat/protocol';
import { t } from '@wombat/protocol/locale';
type Scope = ApprovalScope & {assembly:string};
type Approval = {
  id:string; scope:Scope; fingerprint:string; status:'pending'|'approved'|'declined'|'consumed'; decidedAt?:string;
};
const fingerprint=(scope:Scope)=>digest(JSON.stringify(scope));
const conflict=()=>new CoreError('CHANGE_CONFLICT','The requested approval is no longer pending.');

export class WaitingForApproval extends Error {
  constructor(readonly id:string) { super('Approval required'); }
  result():ApprovalResult {
    return {kind:'approval',status:'waiting',summary:t('cli.approval.required',{id:this.id}),
      next:{operation:'system.approve',continueToken:this.id}};
  }
}

function lookup(db:RecordStore,project:string,id:string) {
  const row=db.read('approval',id);
  if (!row) throw new CoreError('INVALID_ARGUMENT','Unknown approval.');
  const value=row.value as Approval;
  if (value?.id!==id || value.scope?.project!==project || value.fingerprint!==fingerprint(value.scope) ||
      !['pending','approved','declined','consumed'].includes(value.status) ||
      (value.status!=='pending' && !Number.isFinite(Date.parse(value.decidedAt??'')))) throw storageError();
  return {value,version:row.version};
}

// Each reviewed version maps to one decision. Never accept an approval ID from a business request.
export function approvalFor(transaction:StoragePort) {
  return approvalProvider(requireApproval.bind(null,transaction));
}

function requireApproval(transaction:StoragePort,scope:Scope, expectedId:string|undefined, consume:boolean):string {
  const ws=transaction.files.open(scope.project);
  if (ws.project!==scope.project) throw conflict();
  const key=fingerprint(scope);
  const decision=transaction(ws,db=>{
    const ref=db.read('approval-scope',key);
    if (ref) {
      if (typeof ref.value!=='string') throw storageError();
      const {value,version}=lookup(db,ws.project,ref.value);
      if (value.fingerprint!==key) throw storageError();
      if (consume && value.status==='approved') db.save('approval',value.id,{...value,status:'consumed'},version);
      if (value.status!=='declined' && value.status!=='consumed') return value;
    }
    if (expectedId) throw conflict();
    const value:Approval={id:transaction.files.workspaceRecordId(ws.project),scope,fingerprint:key,status:'pending'};
    db.save('approval',value.id,value,0);
    db.save('approval-scope',key,value.id,ref?.version??0);
    return value;
  });
  if (expectedId && (expectedId!==decision.id||decision.status!=='approved')) throw conflict();
  if (decision.status!=='approved') throw new WaitingForApproval(decision.id);
  return decision.id;
}

function pending<T>(id:string,work:(db:RecordStore,value:Approval,version:number)=>T):T {
  const transaction=localStorage().entry;
  const ws=transaction.files.locate(id);
  if (!ws) throw new CoreError('INVALID_ARGUMENT','Unknown approval.');
  return transaction(ws,db=>{
    const {value,version}=lookup(db,ws.project,id);
    if (value.status!=='pending'||db.read('approval-scope',value.fingerprint)?.value!==id) throw conflict();
    return work(db,value,version);
  });
}

export const readApproval=(id:string)=>pending(id,(_,value)=>value);

// Trusted entry point only. This is deliberately absent from the automation operation catalog.
export function decideApproval(id:string,reviewedFingerprint:string,approved:boolean) {
  pending(id,(db,value,version)=>{
    if (reviewedFingerprint!==value.fingerprint || typeof approved!=='boolean') throw conflict();
    db.save('approval',id,{...value,status:approved?'approved':'declined',decidedAt:new Date().toISOString()},version);
  });
}
