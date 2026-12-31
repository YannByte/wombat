import { isTaskResult } from '../../generated/validate-records.js';
import type {TaskSource} from '../../ports/task-source.js';
import type { AssetFiles } from '../workspace-target.js';
import type { WorkspaceStorage } from '../workspace-target.js';
import { digest, storageError, type Authorize } from '@wombat/runtime';
import { CoreError, type Command, type TaskResult, type TaskList } from '../../contracts.js';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { safeFile } from '../material-path.js';

type TaskRequest=Extract<Command,{action:'task_resolve'|'task_read'|'task_list'}>;
type Workspace=ReturnType<AssetFiles['open']>;
type Material=TaskResult['materials'][number];
const invalid=(message:string)=>new CoreError('INVALID_ARGUMENT',message);
const unavailable=()=>new CoreError('WORKSPACE_CONFLICT','The selected task material is unavailable or has changed.');
const limit=1024*1024;

function archived(ws:Workspace,id:string) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) throw storageError();
  return path.join(ws.root,'artifacts','tasks',id);
}

function bytesOf(io:AssetFiles, ws:Workspace,item:Material) {
  const file=item.retained?archived(ws,item.artifactId):path.join(ws.project,safeFile(item.path,io.layout.directories));
  const {bytes,mode}=io.readRegularBytes(file,item.role==='trace'&&item.retained?96*limit:limit);
  if (bytes.length!==item.bytes || digest(bytes)!==item.sha256 || !item.retained && Boolean(mode&0o111)!==item.executable)
    throw unavailable();
  return bytes;
}

function readTask(transaction: WorkspaceStorage, ws:Workspace,id:string) {
  const record=transaction(ws,db=>db.read('task',id)?.value);
  if (!record) throw invalid('Select a task recorded for this project.');
  if (!isTaskResult(record) || record.kind!=='task' || record.project!==ws.project ||
      (record.origin==='agent' ? !record.sourceRef || !record.agent : record.sourceRef!==undefined) ||
      record.taskId!==id || record.selected!==undefined) throw storageError();
  return record;
}

export async function taskAction(transaction: WorkspaceStorage, request:TaskRequest,authorize:Authorize,
  signal:AbortSignal, source?:TaskSource):Promise<TaskResult|TaskList> {
  const ws=transaction.files.open(request.project);
  if (request.action==='task_list') {
    const tasks=transaction(ws,db=>db.ids('task').map(id=>{
      const row=db.read('task',id)?.value;
      if (!isTaskResult(row)||row.project!==ws.project||row.taskId!==id) throw storageError();
      return {taskId:id,recordedAt:row.recordedAt,title:row.prompt.slice(0,120)};
    }));
    return {kind:'tasks',project:ws.project,tasks};
  }
  if (request.action==='task_read') {
    const task=readTask(transaction, ws,request.taskId);
    if (request.artifactId && !task.materials.some(m=>m.artifactId===request.artifactId)) throw invalid('Select a task material.');
    for (const item of task.materials) {
      try {
        const bytes=bytesOf(transaction.files, ws,item);
        if (item.artifactId===request.artifactId) task.selected={artifactId:item.artifactId,base64:bytes.toString('base64')};
      } catch (error) {
        if (!(error instanceof CoreError)) throw error;
        if (item.artifactId===request.artifactId) throw unavailable();
        item.available=false;
        task.gaps.push('UNAVAILABLE:'+item.artifactId);
      }
    }
    return task;
  }
  if ('sourceRef' in request) {
    if (!source || !request.sourceRef.trim()) throw invalid('The agent cannot resolve this reference. Supply manual materials.');
  } else if (!request.prompt.trim()) throw invalid('Supply a task prompt.');
  const seen=new Set<string>();
  for (const {path:name} of request.materials) {
    const key=safeFile(name,transaction.files.layout.directories).normalize('NFC').toLowerCase();
    if (seen.has(key)) throw invalid('Select distinct material paths.');
    seen.add(key);
  }
  authorize({effects:['read','asset'],operation:'task.resolve',project:ws.project,details:'sourceRef' in request?{...request,retainNativeTrace:true}:request});
  let nativeTrace:Uint8Array|undefined;
  const task:TaskResult={kind:'task',origin:'manual',project:ws.project,taskId:transaction.files.workspaceRecordId(ws.project),
    agent:request.agent,prompt:'prompt' in request?request.prompt:'',recordedAt:new Date().toISOString(),
    materials:[],gaps:['LOADING_UNCONFIRMED']};
  if ('sourceRef' in request) {
    const record=await source!.resolve(ws.project,request.sourceRef,signal);
    if (signal.aborted) throw new CoreError('CANCELLED','Task resolution cancelled.');
    if (record.project!==ws.project || record.agent!==request.agent || record.reference!==request.sourceRef ||
        !record.prompt.trim() || request.materials.length) throw unavailable();
    nativeTrace=record.trace;
    if (!nativeTrace.length || nativeTrace.length>96*limit) throw unavailable();
    task.materials.push({artifactId:randomUUID(),path:'native-trace.json',role:'trace',sha256:digest(nativeTrace),
      bytes:nativeTrace.length,retained:true,available:true,executable:false});
    task.origin='agent';
    task.prompt=record.prompt;
    task.sourceRef=record.reference;
    task.gaps.push(...record.gaps);
  }
  const selected=request.materials.map(({path:name,sha256,role,retain})=>{
    const {bytes,mode}=transaction.files.readRegularBytes(path.join(ws.project,name),limit);
    if (digest(bytes)!==sha256) throw unavailable();
    const item:Material={artifactId:randomUUID(),path:name,sha256,role,bytes:bytes.length,executable:Boolean(mode&0o111),
      retained:retain,available:true};
    task.materials.push(item);
    return {item,bytes};
  });
  for (const role of ['input','trace','delivery']) {
    if (!task.materials.some(m=>m.role===role)) task.gaps.push('MISSING_'+role.toUpperCase());
  }
  if (!isTaskResult(task)) throw unavailable();
  if (nativeTrace) transaction.files.publishImmutable(ws.root,archived(ws,task.materials[0].artifactId),nativeTrace);
  for (const {item,bytes} of selected) if (item.retained) transaction.files.publishImmutable(ws.root,archived(ws,item.artifactId),bytes);
  transaction(ws,db=>db.save('task',task.taskId,task,0));
  return task;
}

// Cases may inherit selected inputs. Traces, answers and corrections stay outside the executor.
export function caseInputs(transaction: WorkspaceStorage, project:string,id:string) {
  const ws=transaction.files.open(project);
  const task=readTask(transaction, ws,id);
  let total=0;
  const inputs=task.materials.filter(item=>item.role==='input').map(item=>{
    const bytes=bytesOf(transaction.files, ws,item);
    total+=bytes.length;
    if (total>4*limit) throw new CoreError('RESOURCE_LIMIT','Case inputs exceed the snapshot limit.');
    return {path:item.path,bytes,sha256:item.sha256,executable:item.executable};
  });
  return {prompt:task.prompt,origin:task.origin,inputs};
}
