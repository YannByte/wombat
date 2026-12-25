import {fileEdits} from '../edits.js';
import {verifyCaseInputs} from '../../services/cases.js';
import type { AssetFiles } from '../workspace-target.js';
import type { WorkspaceStorage } from '../workspace-target.js';
import {lookup,remember} from '../../services/receipt.js';
import {digest, isMissing, recordOperation as operation, scopedId, type Authorize, type RecordOperation as Operation, within} from '@wombat/runtime';
import { CoreError, type Command, type ChangeResult } from '../../contracts.js';
import { treeFingerprint } from '../../harness.js';
import type { WorkspaceLayout } from '../workspace-target.js';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {checkLinks} from '../check-links.js';
import {scriptAlternatives} from '../command.js';
import { dependencyError, revisionDependencies, revisionView } from './dependencies.js';
import { collectFiles, object } from '../workspace-inventory.js';

export function revisionState(transaction: WorkspaceStorage,project:string,changeId:string,revision:string){
  const change=readChange(transaction,changeStore(transaction.files,changeId),changeId);
  if(project!==change.project)throw missing();
  const candidate=candidateOf(change,revision);
  const receipt=change.applications.filter(a=>a.revision===revision).at(-1);
  let current:'baseline'|'candidate'|'changed'|'unknown'='unknown';
  try{
    verifyLocation(transaction.files,project);
    const text=readTarget(transaction.files,change)?.text??null;
    current=text===candidate.before?'baseline':text===candidate.after?'candidate':'changed';
  }catch{ /* Keep the historical result available if the current path cannot be read safely. */ }
  return {current,activeRevision:change.activeRevision,receipt:receipt?.receiptId,phase:receipt?.phase};
}
type Action = Command;
type Propose = Extract<Action, { action: 'propose' }>;
type ChangeAction = Extract<Action, { action: 'change_review' | 'change_reselect' | 'change_apply' | 'change_undo' | 'change_recheck' }>;
type Guard = { path: string; alternative?:string; sha256: string | null; required?:boolean; executable?:boolean };
type Evidence = NonNullable<ChangeResult['checkEvidence']>;
type ApplyRequest = Extract<ChangeAction, { action: 'change_apply' }>;
type TrialReference = NonNullable<ApplyRequest['verification']>;
type Lineage = { companions?:string[]; unverifiedPaths?:string[]; lessonUses?: ChangeResult['lessonUses']; baseline: TrialReference; parents: NonNullable<ChangeResult['parents']> };
type WriteRequest=Extract<ChangeAction,{action:'change_apply'|'change_reselect'}>;
export type ChangeEvidence = ChangeRequirement & {
  verified: Pick<import('../../contracts.js').EvaluationPlan,'project'|'changeId'|'revision'|'evaluationId'|'activationVersion'|'fixture'>;
};
type ChangeRequirement = {
  action:WriteRequest['action']; reference:TrialReference; changeId:string; project:string;
  revision:string; version:number; activationVersion?:number; baseline?:TrialReference;
};
type RepairProof = Readonly<Evidence & {project:string;changeId:string;revision:string}> | undefined;
type ChangedFile = {path:string;before:string|null;after:string};
type Joint = {companions:string[];unverifiedPaths?:string[]};
type Edit = {
  joint?:Joint;
  additionalFiles?:ChangedFile[]; parentRevision?:string;
  project: string; path: string; before: string | null; after: string; origin: ChangeResult['origin'];
  goal: string; guards: Guard[]; checkEvidence?: Evidence; lineage?: Lineage;
};
type Candidate = Omit<Edit, 'project' | 'path'> & { revision: string };
type Directory = { path: string; identity: string };
type Phase = 'applying' | 'applied' | 'undoing' | 'undone';
type Application = {
  executionScopeSha256:string; undoScopeSha256?:string; undoCount?:number;
  receiptId: string; appliedAt?:string; revision: string; activationVersion: number; phase: Phase; written:number; directories: Directory[]; verification?: TrialReference;
};
type Selection = { requestId: string; expected: number; revision: string; reason: string; verification?: TrialReference };
type Change = {
  version: 2; id: string; project: string; path: string; activeRevision: string; activationVersion: number;
  revisions: Candidate[]; applications: Application[]; selections: Selection[];
};

type ChangeStore = {workspace:ReturnType<AssetFiles['open']>; version:number};
const maxFile = 128 * 1024;
const maxRecord = 2 * 1024 * 1024;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const fingerprint = /^[a-f0-9]{64}$/;
const digestOrAbsent = (text: string | null) => text === null ? null : digest(text);
const conflict = () => new CoreError('CHANGE_CONFLICT', 'The reviewed workspace version has changed.');
const invalid = (message: string) => new CoreError('INVALID_ARGUMENT', message);
const missing = () => new CoreError('CHANGE_NOT_FOUND', 'Change or receipt not found.');
const validText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value);
const validVersion = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const validDigest = (value: unknown): value is string => typeof value === 'string' && fingerprint.test(value);
const targetIn = (project: string, target: unknown): target is string =>
  typeof target === 'string' && path.isAbsolute(target) && target === path.normalize(target) &&
  target !== project && within(project, target);
const receiptSuffix = (id: string, value: unknown): value is string =>
  typeof value === 'string' && value.startsWith(id + '.') && uuid.test(value.slice(id.length + 1));

function changeStore(io:AssetFiles, id:string):ChangeStore {
  const workspace=io.locate(id);
  if (!workspace) throw missing();
  return {workspace,version:0};
}

function revisionFile(store:ChangeStore,id:string,revision:string) {
  return path.join(store.workspace.root,'artifacts','revisions',id+'-'+revision+'.json');
}

function revisionOf(project: string, target: string, candidate: Omit<Candidate, 'revision'>): string {
  const { before, after, origin, goal, guards, checkEvidence } = candidate;
  return digest(JSON.stringify([
    project, path.relative(project, target), digestOrAbsent(before), digest(after), origin, goal, candidate.parentRevision,
    candidate.additionalFiles?.map(item=>[item.path,digestOrAbsent(item.before),digest(item.after)]),
    guards.map(guard => [guard.path, guard.sha256,guard.required,guard.executable,guard.alternative]), checkEvidence?.checkId, checkEvidence?.findingId, ...(candidate.lineage ? [candidate.lineage] : []),...(candidate.joint?[candidate.joint]:[]),
  ]));
}

function isGuard(project: string, value: unknown): value is Guard {
  return object(value) && targetIn(project, value.path) &&
    (value.alternative===undefined || value.sha256===null && targetIn(project,value.alternative)) &&
    (value.required===undefined && value.executable===undefined || value.required===true && typeof value.executable==='boolean') && (value.sha256 === null || validDigest(value.sha256));
}

function isEvidence(value: unknown): value is Evidence {
  return object(value) && typeof value.checkId === 'string' && uuid.test(value.checkId) && validText(value.findingId, 256);
}

function trialRef(value: unknown): value is TrialReference {
  return object(value) && validDigest(value.assessmentId) && typeof value.runId==='string' && uuid.test(value.runId) &&
    ['evaluationId','trialId'].every(key=>typeof value[key]==='string' && scopedId.test(value[key]));
}

function validLineage(value: unknown): value is Lineage {
  return object(value) && trialRef(value.baseline) &&
    (value.lessonUses === undefined || (Array.isArray(value.lessonUses) && value.lessonUses.length <= 8 &&
      value.lessonUses.every(use => object(use) && typeof use.lessonId === 'string' && uuid.test(use.lessonId) &&
        validDigest(use.revision) && ['observation','convention','holdout'].some(kind => kind === use.basis) &&
        (use.effect === 'criterion' ? validText(use.criterionId, 512) :
          ((use.effect === 'practice' || use.effect === 'component') && validDigest(use.sha256)))))) &&
    Array.isArray(value.parents) && value.parents.length <= 100 &&
    value.parents.every(item => object(item) && typeof item.changeId === 'string' && scopedId.test(item.changeId) && validDigest(item.revision));
}

function isCandidate(layout:WorkspaceLayout, project: string, target: string, value: unknown): value is Candidate {
  if (!object(value) || !validDigest(value.revision) ||
      (value.before !== null && typeof value.before !== 'string') || typeof value.after !== 'string' ||
      !validText(value.goal, 512) ||
      !Array.isArray(value.guards) || !value.guards.every(guard => isGuard(project, guard)) ||
      (value.checkEvidence !== undefined && !isEvidence(value.checkEvidence))) return false;
  const { before, after, origin, goal, guards, checkEvidence } = value;
  if (origin !== 'check' && origin !== 'skill' && origin !== 'workspace' && origin !== 'exploration') return false;
  if (origin!=='check' && !layout.editEntry(path.relative(project,target).split(path.sep).join('/'))) return false;
  if (value.parentRevision!==undefined && !validDigest(value.parentRevision)) return false;
  if (value.additionalFiles!==undefined) {
    const seen=new Set([target.toLowerCase()]);
    if (origin!=='workspace' && origin!=='exploration' || !Array.isArray(value.additionalFiles) || value.additionalFiles.length>7) return false;
    for (const file of value.additionalFiles) {
      if (!object(file) || !targetIn(project,file.path) || !(origin==='exploration'||value.joint?layout.revisionEntry:layout.editEntry)(path.relative(project,file.path).split(path.sep).join('/')) ||
          seen.has(file.path.toLowerCase()) || file.before===file.after ||
          typeof file.after!=='string' || Buffer.from(file.after).toString()!==file.after || Buffer.byteLength(file.after)>maxFile ||
          file.before!==null && (typeof file.before!=='string' || Buffer.byteLength(file.before)>maxFile)) return false;
      seen.add(file.path.toLowerCase());
    }
  }
  const lineage = value.lineage;
  if (lineage !== undefined && !validLineage(lineage)) return false;
  if ((origin === 'exploration') !== (lineage !== undefined)) return false;
  if (value.joint!==undefined && (origin!=='workspace'||!object(value.joint)||!Array.isArray(value.joint.companions))) return false;
  const joint=value.joint as Joint|undefined;
  const group=lineage??joint;
  if (group?.companions!==undefined) {
    const names=group.companions;
    if (!Array.isArray(names) || !names.length || names.length>7 || new Set(names).size!==names.length ||
        names.some(name=>typeof name!=='string' || !layout.revisionEntry(name)) ||
        !Array.isArray(value.additionalFiles) || value.additionalFiles.some(f=>!names.includes(path.relative(project,f.path)))) return false;
  }
  if (group?.unverifiedPaths!==undefined) {
    const paths=group.unverifiedPaths;
    if (!group.companions || !Array.isArray(paths) || !paths.length || !paths.every(name=>typeof name==='string' &&
        Array.isArray(value.additionalFiles) && value.additionalFiles.some(f=>path.relative(project,f.path)===name)))
      return false;
  }
  return (checkEvidence === undefined || origin === 'check') && Buffer.from(after).toString('utf8') === after &&
    (before !== after || !!group && !!value.additionalFiles?.length) && Buffer.byteLength(after) <= maxFile && (before === null || Buffer.byteLength(before) <= maxFile) &&
    revisionOf(project, target, { before, after, origin, goal, guards, checkEvidence, lineage,joint,
      additionalFiles:value.additionalFiles as ChangedFile[]|undefined,parentRevision:value.parentRevision as string|undefined }) === value.revision;
}

function isDirectory(project: string, target: string, value: unknown): value is Directory {
  return object(value) && targetIn(project, value.path) && value.path !== target && within(value.path, target) &&
    typeof value.identity === 'string' && /^-?\d{1,20}:-?\d{1,20}$/.test(value.identity);
}

function isApplication(id: string, project: string, target: string, value: unknown): value is Application {
  return object(value) && validDigest(value.executionScopeSha256) &&
    (value.appliedAt===undefined||typeof value.appliedAt==='string'&&Number.isFinite(Date.parse(value.appliedAt))) &&
    (value.undoScopeSha256===undefined || validDigest(value.undoScopeSha256) &&
      Number.isSafeInteger(value.undoCount) && Number(value.undoCount)>=Number(value.written)) &&
    (value.verification === undefined || trialRef(value.verification)) && receiptSuffix(id, value.receiptId) && validDigest(value.revision) &&
    validVersion(value.activationVersion) && ['applying', 'applied', 'undoing', 'undone'].some(phase => phase === value.phase) &&
    Number.isSafeInteger(value.written) && Number(value.written)>=0 && Array.isArray(value.directories) &&
    value.directories.every(dir=>object(dir) && targetIn(project,dir.path));
}

function isSelection(value: unknown): value is Selection {
  return object(value) && (value.verification === undefined || trialRef(value.verification)) && validText(value.requestId, 128) && validVersion(value.expected) &&
    validDigest(value.revision) && validText(value.reason, 512);
}

function readChange(transaction: WorkspaceStorage, file:ChangeStore,id:string):Change {
  const row=transaction(file.workspace,db=>db.read('change',id));
  if (!row) throw missing();
  file.version=row.version;
  const value=row.value;
  if (!object(value) || value.version !== 2) {
    throw new CoreError('CHANGE_STORAGE_UNSUPPORTED', 'This change record format is unsupported.');
  }
  const { project, path: target, activeRevision, activationVersion } = value;
  if (value.id !== id || project!==file.workspace.project || typeof project !== 'string' || !path.isAbsolute(project) || project !== path.normalize(project) ||
      !targetIn(project, target) || !validDigest(activeRevision) || !validVersion(activationVersion) ||
      !Array.isArray(value.revisions) || !value.revisions.every(validDigest) ||
      !Array.isArray(value.applications) || !value.applications.every(item => isApplication(id, project, target, item)) ||
      !Array.isArray(value.selections) || !value.selections.every(isSelection)) throw conflict();
  const {applications,selections}=value;
  const revisions=value.revisions.map(revision=>{
    let item:unknown;
    try { item=JSON.parse(transaction.files.readRegular(revisionFile(file,id,revision),maxRecord).text); }
    catch { throw conflict(); }
    if (!isCandidate(transaction.files.layout,project,target,item) || item.revision!==revision) throw conflict();
    return item;
  });
  const ids = new Set(revisions.map(item => item.revision));
  for (const application of applications) {
    const candidate=revisions.find(item=>item.revision===application.revision);
    if (!candidate) throw conflict();
    const paths=[...entryChanged(candidate)?[target]:[],...(candidate.additionalFiles??[]).map(item=>item.path)];
    if (application.written>paths.length ||
        application.directories.some(dir=>!paths.some(item=>isDirectory(project,item,dir)))) throw conflict();
  }
  if (ids.size !== revisions.length || !ids.has(activeRevision) ||
      new Set(applications.map(item => item.receiptId)).size !== applications.length ||
      applications.some(item => !ids.has(item.revision) || item.activationVersion > activationVersion ||
        (item.phase !== 'undone' && (item.revision !== activeRevision || item.activationVersion !== activationVersion))) ||
      applications.filter(item => item.phase !== 'undone').length > 1 ||
      new Set(selections.map(item => item.requestId)).size !== selections.length ||
      selections.some(item => !ids.has(item.revision) || item.expected >= activationVersion)) throw conflict();
  return { version: 2, id, project, path: target, activeRevision, activationVersion, revisions, applications, selections };
}

function replay(transaction: WorkspaceStorage, file:ChangeStore,op?:Operation) {
  if (!op) return;
  const ref=transaction(file.workspace,db=>lookup(db,op));
  if (!ref) return;
  if (!scopedId.test(ref.id)||!ref.revision) throw conflict();
  const change=readChange(transaction, file,ref.id);
  return result(change,candidateOf(change,ref.revision));
}

function save(transaction: WorkspaceStorage, file:ChangeStore,change:Change,op?:Operation):void {
  const revisions=change.revisions.map(candidate=>{
    const target=revisionFile(file,change.id,candidate.revision);
    const body=JSON.stringify(candidate);
    if (Buffer.byteLength(body)>maxRecord) throw new CoreError('RESOURCE_LIMIT','Revision exceeds its byte limit.');
    if (!transaction.files.stat(target,{throwIfNoEntry:false})) transaction.files.publishImmutable(file.workspace.root,target,body);
    if (transaction.files.readRegular(target,maxRecord).text!==body) throw conflict();
    return candidate.revision;
  });
  const record={...change,revisions};
  if (Buffer.byteLength(JSON.stringify(record))>maxRecord) throw new CoreError('RESOURCE_LIMIT','The change record is too large.');
  file.version=transaction(file.workspace,db=>{
    if (op) remember(db,op,{id:change.id,revision:change.activeRevision});
    return db.save('change',change.id,record,file.version);
  });
}

// Every existing ancestor must be the directory selected by the reviewed path.
function checkAncestors(io:AssetFiles, project: string, file: string): void {
  if (!targetIn(project, file) || io.canonical(project) !== project || !io.stat(project).isDirectory()) throw conflict();
  let current = path.dirname(file);
  while (current !== project) {
    const info = io.stat(current, { throwIfNoEntry: false });
    if (info && (!info.isDirectory() || io.canonical(current) !== current)) throw conflict();
    current = path.dirname(current);
  }
}
function readTarget(io:AssetFiles, change: Pick<Change, 'project' | 'path'>): { text: string; mode: number } | null {
  checkAncestors(io, change.project, change.path);
  return io.stat(change.path, { throwIfNoEntry: false }) ? io.readRegular(change.path, maxFile) : null;
}

function targets(change:Change,candidate:Candidate):ChangedFile[] {
  return [...entryChanged(candidate)?[{path:change.path,before:candidate.before,after:candidate.after}]:[],...candidate.additionalFiles??[]];
}

function observedProgress(io:AssetFiles, change:Change,candidate:Candidate):number {
  let written=0;
  for (const [index,item] of targets(change,candidate).entries()) {
    const text=readTarget(io, {project:change.project,path:item.path})?.text??null;
    if (text===item.after && written===index) written++;
    else if (text!==item.before) throw conflict();
  }
  return written;
}

function verifyBefore(io:AssetFiles, change: Change, candidate: Candidate,written=0, draft=false) {
  if (!draft) {
    const {guards,gaps}=revisionDependencies(io,change.project,targets(change,candidate),candidate.guards);
    if (gaps.length) throw dependencyError(gaps[0]);
    if (JSON.stringify(guards)!==JSON.stringify(candidate.guards)) throw conflict();
  }
  if (observedProgress(io, change,candidate)!==written) throw conflict();
  for (const guard of candidate.guards) {
    checkAncestors(io, change.project, guard.path);
    if (guard.sha256 === null) {
      if (io.stat(guard.path, { throwIfNoEntry: false })) throw conflict();
      if (guard.alternative) {
        const matches=scriptAlternatives(collectFiles(io,change.project),guard.path);
        if (matches?.length!==1 || matches[0].source!==guard.alternative) throw conflict();
      }
    } else if (digest(io.readRegularBytes(guard.path, 1024 * 1024).bytes) !== guard.sha256) throw conflict();
  }
}

function candidateOf(change: Change, revision = change.activeRevision): Candidate {
  const candidate = change.revisions.find(item => item.revision === revision);
  if (!candidate) throw new CoreError('CHANGE_NOT_FOUND', 'Candidate revision not found.');
  return candidate;
}

export function diff(target: string, project: string, candidate:Pick<Candidate,'before'|'after'>): string {
  return fileEdits(target,project,candidate).diff;
}

function result(change: Change, candidate = candidateOf(change), supplied?: Application, view:{includeEdits?:boolean;reviewedDiff?:string}={}): ChangeResult {
  const application = supplied ?? change.applications.find(item =>
    item.revision === candidate.revision && item.phase === 'applied');
  const status = application?.phase ?? 'proposed';
  const entries=targets(change,candidate);
  // Reuse the exact diff approved before a write. Never run a bounded
  // comparison for the first time after a successful mutation.
  const patches=view.reviewedDiff===undefined?entries.map(item=>fileEdits(item.path,change.project,item)):[];
  const files=entries.map((item,index)=>({path:path.relative(change.project,item.path).split(path.sep).join('/'),
    beforeHash:digestOrAbsent(item.before),afterHash:digest(item.after),written:index<(application?.written??0)}));
  const { revision, goal, origin, before, after, checkEvidence } = candidate;
  return { outputVersion: 3, kind: 'change', changeId: change.id, revision, activeRevision: change.activeRevision,
    activationVersion: change.activationVersion, project: change.project, path: change.path, origin, goal,
    beforeHash: digestOrAbsent(before), afterHash: digest(after), diff:view.reviewedDiff??patches.map(p=>p.diff).join(''), status, files,
    ...(view.includeEdits?{edits:patches.flatMap(p=>p.edits)}:{}),
    treeSha256:treeFingerprint(files.map(item=>({root:'workspace',path:item.path,sha256:item.afterHash,executable:false}))),
    ...(candidate.parentRevision?{parents:[{changeId:change.id,revision:candidate.parentRevision}]}:{}),
    ...(checkEvidence ? { checkEvidence } : {}),
    ...(candidate.joint ? {unverifiedPaths:candidate.joint.unverifiedPaths}:{}),
    ...(candidate.lineage ? { unverifiedPaths:candidate.lineage.unverifiedPaths, baseline:candidate.lineage.baseline, parents: candidate.lineage.parents, lessonUses: candidate.lineage.lessonUses } : {}),
    ...(application ? { receiptId: application.receiptId, appliedAt:application.appliedAt, executionScopeSha256:application.executionScopeSha256, undoScopeSha256:application.undoScopeSha256, verification: application.verification } : {}),
  };
}

function removeCreatedDirectories(io:AssetFiles, change: Change, application: Application): void {
  for (const dir of [...application.directories].reverse()) {
    checkAncestors(io, change.project, dir.path);
    if (io.directoryIdentity(dir.path) !== dir.identity) continue;
    try { io.removeDirectory(dir.path); }
    catch (error) {
      if (!isMissing(error) && !(error instanceof Error && 'code' in error &&
          (error.code === 'ENOTEMPTY' || error.code === 'EEXIST'))) throw error;
    }
    io.syncDirectory(path.dirname(dir.path));
  }
}

function recover(transaction: WorkspaceStorage, file: ChangeStore, change: Change): Phase | undefined {
  const pending = change.applications.find(item => item.phase === 'applying' || item.phase === 'undoing');
  if (!pending) return;
  const candidate=candidateOf(change,pending.revision);
  const written=observedProgress(transaction.files, change,candidate);
  if (Math.abs(pending.written-written)>1) throw conflict();
  if (pending.phase==='applying' && written===targets(change,candidate).length) {
    pending.phase='applied';
    // After a crash, the first confirmed complete write is a conservative
    // boundary. Historical receipts without a timestamp remain unknown.
    pending.appliedAt=new Date().toISOString();
  }
  pending.written=written;
  save(transaction, file, change);
  return pending.phase;
}

function verifyLocation(io:AssetFiles, project: string): void {
  io.assertDataOutside(project, 'workspaces');
  io.assertDataOutside(project, 'workspace-locks-v1');
}

function update(transaction: WorkspaceStorage, selected: string, id: string, work: (change: Change, file: ChangeStore) => ChangeResult, receiptId?: string, preview=false): ChangeResult {
  const file = changeStore(transaction.files, id);
  const initial = readChange(transaction, file, id);
  const project = transaction.files.projectRoot(selected);
  if (initial.project !== project) throw missing();
  verifyLocation(transaction.files, project);
  if (within(project, file.workspace.root)) throw invalid('Wombat data must be outside the selected project.');
  return transaction.files.lock(project, () => {
    const change = readChange(transaction, file, id);
    // Recovery can persist progress. Verify ownership before it touches the record.
    if (change.project !== project || transaction.files.projectRoot(selected) !== project) throw conflict();
    if (receiptId && !change.applications.some(application => application.receiptId === receiptId)) throw missing();
    if(preview){
      if(change.applications.some(a=>a.phase==='applying'||a.phase==='undoing'))throw conflict();
    }else recover(transaction, file, change);
    return work(change, file);
  });
}

// A missing, inherited entry stays absent when only companions change.
function entryChanged({before,after,additionalFiles}:Pick<Edit,'before'|'after'|'additionalFiles'>) {
  return before!==after && !(before===null && after==='' && additionalFiles?.length);
}

export function proposeChange(transaction: WorkspaceStorage, edit: Omit<Edit, 'guards'> & { guards?: Guard[] },op?:Operation): ChangeResult {
  const { project, path: target, before, after, origin, goal, guards:explicit, checkEvidence, lineage,joint,additionalFiles } = edit;
  const edits=[...entryChanged(edit)?[{path:target,after}]:[],...additionalFiles??[]];
  const {guards,gaps}=revisionDependencies(transaction.files,project,edits,explicit);
  if ((joint || lineage?.companions) && gaps.length)
    throw dependencyError(gaps[0]);
  if (before === after && !additionalFiles?.length || [before ?? '', after].some(content => Buffer.byteLength(content) > maxFile)) throw conflict();
  const candidate = { before, after, origin, goal, guards, checkEvidence, lineage,joint,additionalFiles,
    revision: revisionOf(project, target, { before, after, origin, goal, guards, checkEvidence, lineage,joint,additionalFiles }) };
  if (!isCandidate(transaction.files.layout,project, target, candidate)) throw invalid('Invalid candidate details.');
  verifyLocation(transaction.files, project);
  const file:ChangeStore={workspace:transaction.files.open(project),version:0};
  const id=transaction.files.workspaceRecordId(project);
  return transaction.files.lock(project, () => {
    const prior=replay(transaction, file,op);
    if (prior) return prior;
    const change: Change = { version: 2, id, project, path: target, activeRevision: candidate.revision, activationVersion: 1,
      revisions: [candidate], applications: [], selections: [] };
    verifyBefore(transaction.files, change, candidate,0,true);
    const review=result(change, candidate);
    save(transaction, file, change, op);
    return review;
  });
}

export function proposeSuggestion(transaction:WorkspaceStorage,project:string,entry:string,before:string|null,
    after:string,goal:string,operationId:string,companions:string[],tree:{additionalFiles:ChangedFile[];guards:Guard[];unverifiedPaths?:string[]}) {
  const target=path.join(project,entry);
  if (!targetIn(project,target)) throw invalid('Invalid suggestion entry.');
  return proposeChange(transaction,{project,path:target,before,after,goal,origin:'workspace',
    joint:{companions,unverifiedPaths:tree.unverifiedPaths},additionalFiles:tree.additionalFiles,guards:tree.guards},
    operation('propose',operationId,{project,target,before,after,goal,companions,tree}));
}

export function proposeExploration(transaction: WorkspaceStorage, project: string, target: string, before: string | null, after: string,
  goal: string, lineage: Lineage, operationId:string, tree?:{additionalFiles:ChangedFile[];guards:Guard[];unverifiedPaths?:string[]}): ChangeResult {
  if (!validLineage(lineage) || !targetIn(project, target)) throw invalid('Invalid exploration target or provenance.');
  return proposeChange(transaction, { project, path: target, before, after, origin: 'exploration', goal,
    lineage:tree?.unverifiedPaths?{...lineage,unverifiedPaths:tree.unverifiedPaths}:lineage,
    additionalFiles:tree?.additionalFiles,guards:tree?.guards },
    operation('exploration.revision',operationId,{project,target,before,after,goal,lineage,tree}));
}

export function proposeWorkspaceEdit(transaction: WorkspaceStorage, request: Propose): ChangeResult {
  const op=operation('propose',request.operationId,request);
  if ('changeId' in request) {
    return update(transaction, request.project, request.changeId, (change, file) => {
      const prior=replay(transaction, file,op);
      if (prior) return prior;
      if (change.activationVersion !== request.activationVersion || change.applications.some(item => item.phase !== 'undone')) throw conflict();
      const current = candidateOf(change);
      verifyBefore(transaction.files, change, current,0,true);
      if (request.content === current.after) {
        if (op) transaction(file.workspace,db=>remember(db,op,{id:change.id,revision:current.revision}));
        return result(change,current);
      }
      if ((current.lineage || current.joint) && current.additionalFiles) throw invalid('Revise all authorized components together.');
      if (request.content === current.before) throw invalid('The proposal must change the workspace file.');
      if (Buffer.byteLength(request.content) > maxFile) throw new CoreError('RESOURCE_LIMIT', 'The candidate file is too large.');
      if (Buffer.from(request.content).toString('utf8') !== request.content) throw invalid('The candidate must be valid UTF-8 text.');
      const edit = { before: current.before, after: request.content,
        origin: current.lineage ? 'exploration' as const : current.origin==='workspace'?'workspace' as const:'skill' as const,
        additionalFiles:current.additionalFiles,parentRevision:current.revision,
        lineage: current.lineage ? { baseline: current.lineage.baseline, parents: [{ changeId: change.id, revision: current.revision }] } : undefined,
        goal: current.goal, guards:revisionDependencies(transaction.files,change.project,
          [{path:change.path,after:request.content},...current.additionalFiles??[]],current.guards).guards };
      const next = { ...edit, revision: revisionOf(change.project, change.path, edit) };
      if (!change.revisions.some(item => item.revision === next.revision)) change.revisions.push(next);
      change.activeRevision = next.revision;
      change.activationVersion++;
      const review=result(change);
      save(transaction, file, change, op);
      return review;
    });
  }
  if (!path.isAbsolute(request.project) || !validText(request.goal, 512)) throw invalid('Specify an absolute workspace and a goal.');
  let project: string;
  try { project = transaction.files.canonical(request.project); }
  catch { throw invalid('The selected workspace is inaccessible.'); }
  if (!transaction.files.layout.editEntry(request.path)) throw invalid('Choose a workspace instruction or Skill.');
  if (op) {
    const prior=replay(transaction, {workspace:transaction.files.open(project),version:0},op);
    if (prior) return prior;
  }
  const additionalFiles=request.additionalFiles?.map(item=>{
    if (!transaction.files.layout.editEntry(item.path)) throw invalid('Choose workspace instructions or Skills.');
    const target=path.resolve(project,item.path);
    const before=readTarget(transaction.files, {project,path:target})?.text??null;
    if (digestOrAbsent(before)!==item.expectedSha256) throw conflict();
    return {path:target,before,after:item.content};
  });
  const target = path.resolve(project, request.path);
  const before = readTarget(transaction.files, { project, path: target })?.text ?? null;
  if (digestOrAbsent(before) !== request.expectedSha256) throw conflict();
  return proposeChange(transaction, { project, path: target, before, after: request.content, origin: additionalFiles?.length || !transaction.files.layout.isSkill(request.path)?'workspace':'skill',additionalFiles,goal: request.goal },op);
}

function verifyCheckEvidence(change: Change, candidate: Candidate, repair: RepairProof): void {
  const evidence = candidate.checkEvidence;
  if (!evidence) throw new CoreError('CHANGE_UNVERIFIED', 'The selected revision has no supported verification evidence.');
  if (!repair || repair.project!==change.project || repair.changeId!==change.id || repair.revision!==candidate.revision ||
      repair.checkId!==evidence.checkId || repair.findingId!==evidence.findingId) {
    throw new CoreError('CHANGE_UNVERIFIED', 'The selected revision no longer has verifiable Check evidence.');
  }
}

function sameReference(a?: TrialReference, b?: TrialReference): boolean {
  return a?.evaluationId === b?.evaluationId && a?.runId === b?.runId && a?.trialId === b?.trialId && a?.assessmentId===b?.assessmentId;
}

export function repairForWrite(transaction:WorkspaceStorage,request:WriteRequest):RepairProof {
  const change=readChange(transaction,changeStore(transaction.files,request.changeId),request.changeId);
  if (change.project!==transaction.files.projectRoot(request.project)) throw missing();
  if (request.action==='change_reselect'
      ? request.verification || change.selections.some(s=>s.requestId===request.requestId)
      : change.applications.some(a=>a.phase==='applied')) return;
  const {checkEvidence}=candidateOf(change,request.revision);
  if (checkEvidence) return {project:change.project,changeId:change.id,revision:request.revision,...checkEvidence};
}

// The entry verifies this exact requirement before entering the write lock.
// A replay returns the original receipt without opening evaluation storage.
export function evidenceForWrite(transaction: WorkspaceStorage, request:WriteRequest):ChangeRequirement|undefined {
  if (!request.verification) return;
  const file=changeStore(transaction.files, request.changeId);
  const change=readChange(transaction, file,request.changeId);
  if (change.project!==transaction.files.projectRoot(request.project)) throw missing();
  const {action,revision,activationVersion,verification}=request;
  if (request.action==='change_reselect' && change.selections.some(s=>s.requestId===request.requestId) ||
      action==='change_apply' && change.applications.some(a=>a.phase==='applied')) return;
  if (change.activationVersion!==activationVersion || action==='change_apply' && change.activeRevision!==revision)
    throw conflict();
  const candidate=candidateOf(change,revision);
  const reselected=change.selections.some(s=>s.expected+1===activationVersion &&
    s.revision===revision && sameReference(verification,s.verification));
  return {action,reference:verification,changeId:change.id,project:change.project,revision,version:file.version,
    activationVersion:action==='change_apply'&&!reselected?activationVersion:undefined,baseline:candidate.lineage?.baseline};
}

function requireEvidence(io:AssetFiles,file:ChangeStore,change:Change,candidate:Candidate,request:WriteRequest,proof?:ChangeEvidence) {
  if (!proof || proof.verified.evaluationId!==proof.reference.evaluationId ||
      proof.verified.changeId!==change.id || proof.verified.project!==change.project ||
      proof.verified.revision!==candidate.revision ||
      (proof.activationVersion!==undefined && proof.verified.activationVersion!==proof.activationVersion) ||
      proof.action!==request.action || proof.project!==change.project || proof.changeId!==change.id ||
      proof.revision!==candidate.revision || !sameReference(proof.reference,request.verification) ||
      !sameReference(proof.baseline,candidate.lineage?.baseline))
    throw new CoreError('CHANGE_UNVERIFIED','The verification does not cover this revision.');
  if(proof.verified.fixture)verifyCaseInputs(io,change.project,proof.verified.fixture);
  if (proof.version!==file.version || proof.activationVersion!==undefined && proof.activationVersion!==change.activationVersion)
    throw conflict();
}

function reselect(transaction: WorkspaceStorage, change: Change, file: ChangeStore, request: Extract<ChangeAction, { action: 'change_reselect' }>, repair: RepairProof, proof: ChangeEvidence|undefined,authorize:Authorize): ChangeResult {
  if (!validText(request.requestId, 128) || !validText(request.reason, 512)) throw invalid('Provide a request ID and a selection reason.');
  const replay = change.selections.find(item => item.requestId === request.requestId);
  if (replay) {
    if (replay.expected !== request.activationVersion || replay.revision !== request.revision || replay.reason !== request.reason ||
        !sameReference(replay.verification, request.verification)) throw conflict();
    return result({ ...change, activeRevision: replay.revision, activationVersion: replay.expected + 1, applications: [] },
      candidateOf(change, replay.revision));
  }
  if (change.activationVersion !== request.activationVersion || change.activeRevision === request.revision ||
      change.applications.some(item => item.phase !== 'undone')) throw conflict();
  const candidate = candidateOf(change, request.revision);
  if (candidate.checkEvidence && !request.verification) verifyCheckEvidence(change, candidate, repair);
  else {
    if (!request.verification) throw new CoreError('CHANGE_UNVERIFIED', 'Select a verified candidate trial.');
    requireEvidence(transaction.files,file,change,candidate,request,proof);
  }
  verifyBefore(transaction.files, change, candidate);
  const {diff}=result(change,candidate);
  authorize({effects:['asset'],operation:'change.reselect',project:change.project,details:{request,diff}});
  change.activeRevision = candidate.revision;
  change.activationVersion++;
  change.selections.push({ requestId: request.requestId, expected: request.activationVersion,
    revision: request.revision, reason: request.reason, verification: request.verification });
  save(transaction, file, change);
  return result(change, candidate, undefined, {reviewedDiff:diff});
}

function createDirectories(transaction: WorkspaceStorage, change: Change, application: Application, file: ChangeStore,target:string): void {
  const missingPaths: string[] = [];
  for (let parent = path.dirname(target); parent !== change.project; parent = path.dirname(parent)) {
    if (transaction.files.stat(parent, { throwIfNoEntry: false })) break;
    missingPaths.push(parent);
  }
  for (const directory of missingPaths.reverse()) {
    checkAncestors(transaction.files, change.project, directory);
    transaction.files.createDirectory(directory);
    const identity = transaction.files.directoryIdentity(directory);
    if (!identity || transaction.files.canonical(directory) !== directory) throw conflict();
    application.directories.push({ path: directory, identity });
    save(transaction, file, change);
    transaction.files.syncDirectory(path.dirname(directory));
  }
}

function apply(transaction: WorkspaceStorage, change: Change, file: ChangeStore, request: ApplyRequest, repair: RepairProof,
  proof: ChangeEvidence|undefined, authorize:Authorize): ChangeResult {
  const { revision, activationVersion, verification } = request;
  if (change.activeRevision !== revision || change.activationVersion !== activationVersion) throw conflict();
  const candidate = candidateOf(change);
  const review=result(change,candidate);
  // A manual review cannot substitute for a failed or missing trial on a runnable revision.
  const manual=(candidate.lineage??candidate.joint)?.unverifiedPaths;
  if (manual) {
    if (verification || request.reviewedTreeSha256!==review.treeSha256)
      throw new CoreError('CHANGE_UNVERIFIED','Review the untested components and pin the entire tree.');
  } else if (request.reviewedTreeSha256) throw invalid('This revision requires its normal evidence.');
  const currentApplication = change.applications.find(item => item.phase === 'applied');
  if (currentApplication) {
    if (currentApplication.activationVersion !== activationVersion || !sameReference(currentApplication.verification,verification) ||
        observedProgress(transaction.files, change,candidate)!==targets(change,candidate).length) throw conflict();
    return result(change, candidate, currentApplication, {reviewedDiff:review.diff});
  }
  if (candidate.origin === 'check') verifyCheckEvidence(change, candidate, repair);
  if (candidate.lineage && !verification && !manual) throw new CoreError('CHANGE_UNVERIFIED', 'An exploration requires verified improvement.');
  if (verification) requireEvidence(transaction.files,file,change,candidate,request,proof);
  const pending=change.applications.find(a=>a.phase==='applying'||a.phase==='undoing');
  if (pending && (pending.phase!=='applying'||!sameReference(verification,pending.verification))) throw conflict();
  verifyBefore(transaction.files, change,candidate,pending?.written);
  if(request.preview)return review;
  const executionScopeSha256=authorize({effects:['write'],operation:'change.apply',project:change.project,details:{
    changeId:change.id,revision,activationVersion,goal:candidate.goal,treeSha256:review.treeSha256,
    files:review.files,diff:review.diff,unverifiedPaths:manual,checkEvidence:candidate.checkEvidence,verification,
  }},pending?.executionScopeSha256);
  const application:Application=pending??{receiptId:change.id+'.'+randomUUID(),revision,activationVersion,
    phase:'applying',written:0,directories:[],verification,executionScopeSha256};
  if (!pending) {
    change.applications.push(application);
    save(transaction, file,change);
  }
  const entries=targets(change,candidate);
  for (let i=application.written;i<entries.length;i++) {
    const item=entries[i];
    const validate=()=>{
      if(proof?.verified.fixture)verifyCaseInputs(transaction.files,change.project,proof.verified.fixture);
      verifyBefore(transaction.files, change,candidate,i);
    };
    validate();
    if (item.before===null) {
      createDirectories(transaction, change,application,file,item.path);
      validate();
      transaction.files.writeNewFile(item.path,item.after);
    } else {
      const current=readTarget(transaction.files, {project:change.project,path:item.path});
      if (!current) throw conflict();
      transaction.files.atomicWrite(item.path,item.after,current.mode,validate);
    }
    if (observedProgress(transaction.files, change,candidate)!==i+1) throw conflict();
    application.written=i+1;
    save(transaction, file,change);
  }
  if (recover(transaction, file, change) !== 'applied') throw conflict();
  return result(change, candidate, application, {reviewedDiff:review.diff});
}

function undo(transaction: WorkspaceStorage, change: Change, file: ChangeStore, receiptId: string, authorize:Authorize): ChangeResult {
  const application = change.applications.find(item => item.receiptId === receiptId);
  if (!application) throw missing();
  const candidate = candidateOf(change, application.revision);
  const entries=targets(change,candidate);
  const written=observedProgress(transaction.files, change,candidate);
  if (application.phase==='undone') {
    if (written!==0) throw conflict();
    return result(change,candidate,application);
  }
  if (written!==application.written || application.phase==='applied' && written!==entries.length) throw conflict();
  const undoCount=application.undoCount??written;
  if (undoCount>entries.length || written>undoCount) throw conflict();
  const review=result(change,candidate);
  application.undoScopeSha256=authorize({effects:['write'],operation:'change.undo',project:change.project,details:{
    receiptId,changeId:change.id,revision:candidate.revision,activationVersion:application.activationVersion,
    files:review.files.slice(0,undoCount).map(({path,beforeHash,afterHash})=>({path,from:afterHash,to:beforeHash})),
    directories:application.directories.map(dir=>path.relative(change.project,dir.path)),
    originalDiff:entries.slice(0,undoCount).map(item=>diff(item.path,change.project,item)).join(''),
  }},application.undoScopeSha256);
  application.undoCount=undoCount;
  application.phase='undoing';
  save(transaction, file,change);
  for (let i=written-1;i>=0;i--) {
    const item=entries[i];
    const verify=()=>{if (observedProgress(transaction.files, change,candidate)!==i+1) throw conflict();};
    const current=readTarget(transaction.files, {project:change.project,path:item.path});
    if (!current) throw conflict();
    verify();
    if (item.before===null) {
      transaction.files.removeFile(item.path);
      transaction.files.syncDirectory(path.dirname(item.path));
    } else transaction.files.atomicWrite(item.path,item.before,current.mode,verify);
    if (observedProgress(transaction.files, change,candidate)!==i) throw conflict();
    application.written=i;
    save(transaction, file,change);
  }
  if (observedProgress(transaction.files, change,candidate)!==0) throw conflict();
  removeCreatedDirectories(transaction.files, change,application);
  application.phase='undone';
  change.activationVersion++;
  save(transaction, file,change);
  return result(change, candidate, application, {reviewedDiff:review.diff});
}

export function changeAction(transaction: WorkspaceStorage, request: ChangeAction, repair: RepairProof, proof: ChangeEvidence|undefined,
  authorize:Authorize=()=>{throw conflict();}): ChangeResult {
  if (request.action === 'change_undo' || request.action === 'change_recheck') {
    const id = request.receiptId.split('.')[0];
    if (!scopedId.test(id) || !receiptSuffix(id, request.receiptId)) throw missing();
    return update(transaction, request.project, id, (change, file) => {
      if (request.action === 'change_undo') return undo(transaction, change, file, request.receiptId,authorize);
      const receipt = change.applications.find(item => item.receiptId === request.receiptId)!;
      const candidate = candidateOf(change, receipt.revision);
      if (receipt.phase !== 'applied' || observedProgress(transaction.files, change,candidate)!==targets(change,candidate).length) throw conflict();
      return result(change, candidate, receipt);
    }, request.receiptId);
  }
  return update(transaction, request.project, request.changeId, (change, file) => {
    switch (request.action) {
      case 'change_review': {
        const candidate = candidateOf(change, request.revision);
        const last = [...change.applications].reverse().find(item => item.revision === candidate.revision);
        return result(change, candidate, last, {includeEdits:request.includeEdits});
      }
      case 'change_reselect': return reselect(transaction, change, file, request, repair, proof,authorize);
      case 'change_apply': return apply(transaction, change, file, request, repair, proof,authorize);
    }
  },undefined,request.action==='change_apply'&&request.preview);
}

// Rules may report unresolved requirements, but must never silently
// substitute new contents for a dependency already bound to the revision.
export function checkFiles(transaction:WorkspaceStorage,project:string,signal?:AbortSignal,
    ref?:{changeId:string;revision:string},roots:string[]=[]) {
  const io=transaction.files;
  if (!ref) return collectFiles(io,project,signal,undefined,checkLinks(io,project,roots));
  const file=changeStore(io,ref.changeId);
  verifyLocation(io,project);
  if (within(project,file.workspace.root)) throw invalid('Wombat data must be outside the selected project.');
  return io.lock(project,()=>{
    const change=readChange(transaction,file,ref.changeId);
    if (change.project!==project) throw invalid('Check the revision in its own workspace.');
    const candidate=candidateOf(change,ref.revision);
    if (observedProgress(io,change,candidate)!==0) throw conflict();
    for (const guard of candidate.guards) checkAncestors(io,project,guard.path);
    return revisionView(io,project,targets(change,candidate),candidate.guards,signal);
  });
}

export function candidateForEvaluation(transaction: WorkspaceStorage, changeId:string, revision:string, skillOnly=false) {
  return readCandidate(transaction,changeId,revision,skillOnly?'skill':'task');
}

function readCandidate(transaction: WorkspaceStorage,changeId:string,revision:string,mode:'skill'|'task'):
  { project: string; target: string; activationVersion: number; baseline: string | null; candidate: string; dependencies: Guard[]; companions?:string[]; additionalFiles?:ChangedFile[] } {
  const file = changeStore(transaction.files, changeId);
  const initial = readChange(transaction, file, changeId);
  verifyLocation(transaction.files, initial.project);
  if (within(initial.project, file.workspace.root)) throw invalid('Wombat data must be outside the selected project.');
  return transaction.files.lock(initial.project, () => {
    const change = readChange(transaction, file, changeId);
    if (change.project !== initial.project) throw conflict();
    const candidate = candidateOf(change, revision);
    if (mode==='skill' && path.basename(change.path) !== 'SKILL.md') {
      throw invalid('Select a single-file Skill candidate revision.');
    }
    verifyBefore(transaction.files, change, candidate);
    return { project: change.project, target: path.relative(change.project, change.path), activationVersion: change.activationVersion,
      baseline: candidate.before, candidate: candidate.after, dependencies: candidate.guards,companions:(candidate.lineage??candidate.joint)?.companions,
      additionalFiles:candidate.additionalFiles?.map(item=>({...item,path:path.relative(change.project,item.path).split(path.sep).join('/')})) };
  });
}

// An archived revision remains readable after application or undo. Never use this read to authorize writes.
export function archivedRevision(transaction: WorkspaceStorage, changeId: string, revision: string) {
  const change = readChange(transaction, changeStore(transaction.files, changeId), changeId);
  verifyLocation(transaction.files, change.project);
  const candidate = candidateOf(change, revision);
  const receipt = change.applications.filter(item => item.revision === revision).at(-1);
  const target = path.relative(change.project, change.path).split(path.sep).join('/');
  return { project: change.project, target, before: candidate.before, after: candidate.after,
    files:candidate.additionalFiles?.map(f=>({...f,path:path.relative(change.project,f.path).split(path.sep).join('/')})),
    multiple:!!candidate.additionalFiles?.length,baseline:candidate.lineage?.baseline,parents: candidate.lineage?.parents ?? [], phase: receipt?.phase, guards: candidate.guards };
}
