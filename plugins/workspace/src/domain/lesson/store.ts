import { isLessonRevision } from '../../generated/validate-records.js';
import type {WorkspacePersistence} from '../../storage.js';
import {lookup,remember} from '../../services/receipt.js';
import {digest, type RecordOperation as Operation} from '@wombat/runtime';
import { CoreError, type LessonResult, type LessonRevision } from '../../contracts.js';
import { randomUUID } from 'node:crypto';
import { dump, JSON_SCHEMA, load } from 'js-yaml';
import path from 'node:path';
import { object } from '../workspace-inventory.js';

const limit = 2 * 1024 * 1024;
const damaged = () => new CoreError('INVALID_RECORD', 'Unsupported or damaged lesson journal.');
export const invalid = (message: string) => new CoreError('INVALID_ARGUMENT', message);
export const unavailable = (message: string) => new CoreError('LESSON_UNAVAILABLE', message);
export type Reference = NonNullable<LessonRevision['previous']>;
export type Draft = Omit<LessonRevision, 'lessonId' | 'revision' | 'status' | 'reason'>;

export function result(project: string, lessons: LessonRevision[] = []): LessonResult {
  return { kind: 'lesson', outputVersion: 1, project, lessons, conflicts: [] };
}

function markdown(item: LessonRevision) {
  const {project,lessonId,revision,status,reason,practice,...meta}=item;
  const header=dump({id:lessonId,...meta},{schema:JSON_SCHEMA,noRefs:true,lineWidth:-1});
  return '---\n'+header+'---\n'+practice+'\n';
}

function parse(text:string,project:string):LessonRevision {
  try {
    const parts=/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text);
    if (!parts) throw damaged();
    const header=load(parts[1],{schema:JSON_SCHEMA});
    if (!object(header) || typeof header.id!=='string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(header.id) ||
        ['status','reason','lessonId','revision','project','practice'].some(k=>Object.hasOwn(header,k))) throw damaged();
    const {id,...metadata}=header;
    const item={...metadata,project,lessonId:id,revision:digest(text),status:'pending',practice:parts[2].trim()};
    if (!isLessonRevision(item) ||
        [item.taskKey,item.topic,item.practice,item.counterexample,item.invalidWhen].some(s=>!s.trim() || /[\x00-\x1f\x7f]/.test(s)) ||
        item.previous && item.previous.lessonId!==id) throw damaged();
    return item;
  } catch { throw damaged(); }
}

export function find(items: LessonRevision[], ref: Reference): LessonRevision {
  const item = items.find(row => row.lessonId === ref.lessonId && row.revision === ref.revision);
  if (!item) throw unavailable('The lesson revision does not belong to this workspace.');
  return item;
}

export function append(items: LessonRevision[], draft: Draft, reservedId?:string) {
  const previous = draft.previous && find(items, draft.previous);
  if (previous && (previous.status === 'superseded' ||
      items.some(item => item.lessonId === previous.lessonId && item.status === 'confirmed' && item !== previous))) {
    throw unavailable('The lesson changed. Review its current revision.');
  }
  const item: LessonRevision = { ...draft, lessonId: previous?.lessonId ?? reservedId ?? randomUUID(), revision: '', status: 'pending' };
  item.revision = digest(markdown(item));
  const existing = items.find(row => row.lessonId === item.lessonId && row.revision === item.revision);
  if (existing) return existing;
  if (items.length >= 512) throw new CoreError('RESOURCE_LIMIT', 'The workspace lesson journal is full.');
  items.push(item);
  return item;
}

type Decision = Reference & {status:'confirmed'|'suspended';reason?:string;confirmedAt?:string;basis?:string};
type Asset = {file:string;text:string;item:LessonRevision};
const key=(item:Reference)=>item.lessonId+':'+item.revision;

type DraftRegistration={id?:string;prior?:Reference;result?:Reference};
export function journal<T>(transaction: WorkspacePersistence, workspace:string,action:(items:LessonRevision[],project:string,registration:DraftRegistration)=>T,
  frozen:Reference[]=[],draft?:Reference,op?:Operation):T {
  const ws=transaction.files.open(workspace);
  const {project,root}=ws;
  const dir=path.join(root,'lessons');
  return transaction.files.lock(dir,()=>{
    // The Markdown file and its receipt cannot be committed in one transaction.
    // Reserve the same lesson ID before publishing, then record the exact revision.
    const registration:DraftRegistration=op?transaction(ws,db=>{
      const ref=lookup(db,op);
      if (ref) {
        if (!ref.revision) throw damaged();
        return {prior:{lessonId:ref.id,revision:ref.revision}};
      }
      const intent={...op,key:'intent:'+op.key};
      const existing=lookup(db,intent);
      if (existing) return existing;
      const reservation={id:randomUUID()};
      remember(db,intent,reservation);
      return reservation;
    }):{};
    if (registration.prior) draft=registration.prior;
    const assets=new Map<string,Asset>();
    for (const name of transaction.files.names(dir).filter(n=>/\.md$/i.test(n))) {
      const file=path.join(dir,name);
      const text=transaction.files.readRegular(file,limit).text;
      const item=parse(text,project);
      if (assets.has(item.lessonId) || assets.size>=512) throw damaged();
      assets.set(item.lessonId,{file,text,item});
    }
    const items=[...assets.values()].map(asset=>asset.item);
    // A replacement is visible by exact reference only. The active Markdown
    // file remains authoritative until the user confirms the new revision.
    let replacement:Asset|undefined;
    if (draft && /^[a-f0-9]{64}$/.test(draft.revision)) {
      const current=assets.get(draft.lessonId);
      if (current && key(current.item)!==key(draft)) {
        const file=path.join(root,'artifacts','snapshots',draft.revision,'lesson.md');
        if (!transaction.files.stat(file,{throwIfNoEntry:false})?.isFile()) throw unavailable('Unknown lesson draft.');
        const text=transaction.files.readRegular(file,limit).text;
        const item=parse(text,project);
        if (key(item)!==key(draft)||!item.previous||key(item.previous)!==key(current.item))
          throw unavailable('The lesson changed after this draft was prepared.');
        replacement={item,file:current.file,text};
        items.push(item);
      }
    }
    // Only a frozen plan may resolve an approved revision from the archive.
    for (const ref of frozen) {
      if (items.some(item=>key(item)===key(ref))) continue;
      if (!/^[a-f0-9]{64}$/.test(ref.revision)) throw damaged();
      const item=parse(transaction.files.readRegular(path.join(root,'artifacts','snapshots',ref.revision,'lesson.md'),limit).text,project);
      if (key(item)!==key(ref)) throw damaged();
      items.push(item);
    }
    const decisions=transaction(ws,db=>items.map(item=>db.read('lesson',key(item))));
    for (const [idx,item] of items.entries()) {
      const entry=decisions[idx];
      if (!entry) continue;
      if (replacement?.item===item) throw unavailable('Review the current lesson.');
      const value=entry.value;
      if (!object(value) || value.lessonId!==item.lessonId || value.revision!==item.revision ||
          value.status!=='confirmed' && value.status!=='suspended' ||
          value.status==='confirmed' && (typeof value.confirmedAt!=='string' || value.basis!==item.basis)) throw damaged();
      item.status=value.status;
      if (typeof value.reason==='string') item.reason=value.reason;
    }
    const before=items.map(({status,reason})=>({status,reason}));
    const response=action(items,project,registration);
    for (const item of items.slice(before.length)) {
      const text=markdown(item);
      const existing=assets.get(item.lessonId);
      if (existing) {
        if (!item.previous || key(existing.item)!==key(item.previous)) throw unavailable('The lesson has changed.');
        transaction.files.keepSnapshot(root,item.revision,'lesson.md',text);
      } else transaction.files.publishImmutable(root,path.join(dir,item.lessonId+'.md'),text);
    }
    const updates=new Map<string,{version:number;decision:Decision}>();
    for (const [index,item] of items.entries()) {
      if (item.status!=='confirmed' && item.status!=='suspended') continue;
      if (before[index]?.status===item.status && before[index]?.reason===item.reason) continue;
      const {lessonId,revision,status,reason,basis}=item;
      const prior=decisions[index]?.value as Decision|undefined;
      let confirmedAt=prior?.confirmedAt;
      if (status==='confirmed') {
        let current=assets.get(lessonId);
        if (current && replacement?.item===item) {
          const {file,text}=replacement;
          const expected=current.text;
          transaction.files.atomicWrite(file,text,0o600,()=>{
            if (transaction.files.readRegular(file,limit).text!==expected) throw unavailable('The lesson changed before confirmation.');
          });
          current=replacement;
        }
        if (!current || key(current.item)!==key(item)) throw unavailable('Review the current lesson.');
        transaction.files.keepSnapshot(root,revision,'lesson.md',current.text);
        if (digest(transaction.files.readRegular(current.file,limit).text)!==revision) throw unavailable('Review the current lesson.');
        confirmedAt=new Date().toISOString();
      }
      updates.set(key(item),{version:decisions[index]?.version??0,decision:{lessonId,revision,status,reason,basis,confirmedAt}});
    }
    if (updates.size || registration.result) transaction(ws,db=>{
      if (op && registration.result) {
        const {lessonId,revision}=registration.result;
        remember(db,op,{id:lessonId,revision});
      }
      for (const [id,{version,decision}] of updates) db.save('lesson',id,decision,version);
    });
    return response;
  },true);
}
