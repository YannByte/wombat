import { isEvaluationCase, isCaseResult } from '../generated/validate-records.js';
import type { AssetFiles,WorkspaceLayout } from '../domain/workspace-target.js';
import { digest, storageError, type Authorize, workspaceSlug } from '@wombat/runtime';
import {
  CoreError, type Command, type CaseResult, type EvaluationCase, type EvaluationPlan,
  type SkillEvaluation,
} from '../contracts.js';
import { dump, JSON_SCHEMA, load as yaml } from 'js-yaml';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { object } from '../domain/workspace-inventory.js';

const conflict=(message:string)=>new CoreError('CHANGE_CONFLICT',message);
const invalid=(message:string)=>new CoreError('INVALID_ARGUMENT',message);
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
type Save=Extract<Command,{action:'case_save'}>;
type TrialReference=NonNullable<EvaluationPlan['baseline']>;
type Origin={project:string;evaluationId:string;target:string};
export type CaseSource=Origin & (
  | {kind:'task';trial:TrialReference;prompt:string;requires?:string[];criteria:EvaluationPlan['criteria'];blind:EvaluationPlan['blind'];
     inputs:EvaluationPlan['inputs'];fixture?:ReturnType<typeof collectInputs>}
  | {kind:'skill_trigger';inputs:SkillEvaluation['inputs'];probes:NonNullable<Save['probes']>}
);
import { inspectTarget, validateCriterion } from './snapshot.js';
import { collectInputs, inputIdentities, outsideProject, safeFile } from './snapshot.js';

type Request = Extract<Command,{action:'suite_create'|'case_save'|'case_get'|'case_list'|'case_update'|'case_archive'|'case_refresh'|'case_export'}>;
export type Draft = NonNullable<CaseResult['draft']>;
type Workspace = ReturnType<AssetFiles['open']>;
type TaskInputs=(project:string,id:string)=>{origin:'agent'|'manual';prompt:string;inputs:ReturnType<typeof collectInputs>};
const canonical = (name:string) => name.normalize('NFC').toLowerCase();

function parseCase(layout:WorkspaceLayout,text:string,project:string):EvaluationCase {
  try {
    const data=yaml(text,{schema:JSON_SCHEMA});
    if (!object(data) || typeof data.id!=='string' || !uuid.test(data.id) ||
        ['caseId','project','revision'].some(key=>Object.hasOwn(data,key))) throw storageError();
    const {id,...fields}=data;
    const item={...fields,project,caseId:id,revision:digest(text)};
    if (!isEvaluationCase(item)) throw storageError();
    validateDraft(layout,{...item,files:item.inputs.map(i=>i.path)},item.provenance?.source?.path);
    for (const input of item.inputs) {
      if (item.inputMode==='frozen_fixture'?input.fixtureKey!==input.sha256:input.fixtureKey!==undefined) throw storageError();
    }
    return item;
  } catch { throw storageError(); }
}

function load(io:AssetFiles, ws:Workspace) {
  const dir=path.join(ws.root,'cases');
  const files=new Map<string,string>();
  const items:EvaluationCase[]=[];
  for (const name of io.names(dir).filter(name=>/\.ya?ml$/i.test(name))) {
    const file=path.join(dir,name);
    const item=parseCase(io.layout,io.readRegular(file,2*1024*1024).text,ws.project);
    if (files.has(item.caseId) || files.size>=64) throw storageError();
    files.set(item.caseId,file);
    items.push(item);
  }
  items.sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.caseId.localeCompare(b.caseId));
  return {dir,files,items};
}

export function caseSnapshot(io:AssetFiles, project:string) {
  const ws = io.open(project);
  return io.lock(ws.root,()=>load(io, ws).items,true);
}

export function readSuiteDefinition(io:Pick<AssetFiles,'open'|'names'|'readRegular'>, project:string,id:string) {
  const found=findSuite(io,project,id);
  if (!found) throw new CoreError('SUITE_NOT_FOUND','Unknown Suite.');
  return found;
}
function findSuite(io:Pick<AssetFiles,'open'|'names'|'readRegular'>, project:string,id:string) {
  const {root}=io.open(project);
  const dir=path.join(root,'suites');
  let result:{id:string;revision:string;caseIds:string[];text:string}|undefined;
  for (const name of io.names(dir).filter(n=>/\.ya?ml$/i.test(n))) {
    const text=io.readRegular(path.join(dir,name),128*1024).text;
    let data:unknown;
    try { data=yaml(text,{schema:JSON_SCHEMA}); } catch { throw storageError(); }
    if (!object(data) || typeof data.id!=='string' || !data.id.trim()) throw storageError();
    if (data.id!==id) continue;
    const ids=data.caseIds;
    if (result || Object.keys(data).some(key=>!['id','caseIds'].includes(key)) || !Array.isArray(ids) ||
        !ids.length || ids.length>64 || new Set(ids).size!==ids.length ||
        ids.some(value=>typeof value!=='string' || !uuid.test(value))) throw storageError();
    result={id,revision:digest(text),caseIds:ids,text};
  }
  return result;
}

export function freezeCases(io:AssetFiles, project:string,rows:{caseId:string;revision:string;status:string}[],
    suite?:{id:string;revision:string}) {
  const ws=io.open(project);
  io.lock(ws.root,()=>{
    const {files}=load(io, ws);
    for (const row of new Map(rows.map(r=>[r.caseId,r])).values()) {
      const file=files.get(row.caseId);
      if (!file) throw conflict('Case unavailable during planning.');
      const text=io.readRegular(file,2*1024*1024).text;
      const item=parseCase(io.layout,text,project);
      if (item.caseId!==row.caseId || item.revision!==row.revision) throw conflict('Case changed during planning.');
      io.keepSnapshot(ws.root,row.revision,'case.yaml',text);
      if (row.status==='skipped') continue;
      for (const input of item.inputs) {
        const source=input.fixtureKey?path.join(ws.root,'fixtures',item.caseId,input.sha256):path.join(project,safeFile(input.path,io.layout.directories));
        const {bytes,mode}=io.readRegularBytes(source,1024*1024);
        if (digest(bytes)!==input.sha256 || (!input.fixtureKey && !!(mode&0o111)!==input.executable))
          throw conflict('Input changed during planning.');
        io.keepSnapshot(ws.root,row.revision,input.sha256,bytes);
      }
    }
    if (suite) {
      const current=readSuiteDefinition(io, project,suite.id);
      if (current.revision!==suite.revision) throw conflict('Suite changed during planning.');
      io.keepSnapshot(ws.root,suite.revision,'suite.yaml',current.text);
    }
  },true);
}

export function frozenCase(io:AssetFiles, project:string,row:{caseId:string;revision:string},suite?:{id:string;revision:string}) {
  const dir=path.join(io.open(project).root,'artifacts','snapshots');
  if (suite && digest(io.readRegular(path.join(dir,suite.revision,'suite.yaml'),128*1024).text)!==suite.revision) throw storageError();
  const item=parseCase(io.layout,io.readRegular(path.join(dir,row.revision,'case.yaml'),2*1024*1024).text,project);
  if (item.caseId!==row.caseId || item.revision!==row.revision) throw storageError();
  for (const input of item.inputs) {
    const {bytes}=io.readRegularBytes(path.join(dir,row.revision,input.sha256),1024*1024);
    if (digest(bytes)!==input.sha256) throw storageError();
  }
  return item;
}

// A snapshot establishes what ran, not whether a workspace-linked Case
// still describes this project. This check is also used under the write lock.
export function verifyCaseInputs(io:AssetFiles,project:string,ref:{caseId:string;revision:string}) {
  const original=frozenCase(io,project,ref);
  if(original.inputMode==='frozen_fixture')return;
  const current=load(io,io.open(project)).items.find(item=>item.caseId===ref.caseId);
  if(!current || current.revision!==ref.revision || current.status!=='active' || caseHealth(io,current).health!=='ready')
    throw conflict('The Case or its workspace inputs changed. Review the current version and plan again.');
}

export function validateDraft(layout:WorkspaceLayout,draft:Draft,source?:string) {
  if (!draft.title.trim() || draft.tags?.some(tag=>!tag.trim())) throw invalid('Choose a title and nonempty tags.');
  if (source) safeFile(source);
  const target = draft.target;
  if (target !== '*' && !layout.accepts(target)) throw invalid('Invalid Case target.');
  const files = (draft.files ?? []).map(name=>safeFile(name,layout.directories)).map(canonical);
  if (files.length>32) throw invalid('Select up to 32 inputs for a Case.');
  if (new Set(files).size!==files.length || files.includes(canonical(target)) || (source && files.includes(canonical(source)))) throw invalid('Conflicting Case inputs.');
  if (draft.caseType==='skill_trigger') {
    const probes = draft.probes ?? [];
    if (!target.endsWith('/SKILL.md') || draft.inputMode==='frozen_fixture' || draft.prompt || draft.requires || draft.criteria || draft.blind ||
      !probes.length || new Set(probes.map(p=>p.id)).size!==probes.length ||
      new Set(probes.map(p=>p.prompt.trim())).size!==probes.length || probes.some(p=>!p.id.trim() || !p.prompt.trim() || !p.split)) {
      throw invalid('Supply distinct probes with explicit splits for a native Skill.');
    }
  } else {
    if (!draft.prompt?.trim() || !draft.criteria?.some(c=>c.mandatory!==false) || draft.probes ||
      new Set(draft.criteria.map(c=>c.id)).size!==draft.criteria.length) throw invalid('Supply a task and distinct criteria.');
    const paths = new Set<string>();
    for (const rule of draft.criteria) {
      validateCriterion(rule,target);
      if (rule.kind !== 'command') paths.add(rule.path);
    }
    if (paths.size>4 || draft.blind && (!paths.has(draft.blind.path) || draft.blind.dimensions.some(d=>!d.trim()))) throw invalid('Invalid Case artifacts.');
  }
}

export function matchingCases(cases:CaseResult['cases'],caseId?:string,query='') {
  if (caseId) return cases.filter(item=>item.caseId===caseId);
  const exact=cases.filter(item=>item.caseId===query || item.title===query);
  return exact.length?exact:cases.filter(item=>!query || item.title.includes(query) ||
    query.includes(item.title) || item.tags.some(tag=>query.includes(tag)));
}

export function caseHealth(io:AssetFiles, item:EvaluationCase):CaseResult['cases'][number] {
  const {project,target,caseId,revision,title,tags,caseType,status} = item;
  const stalePaths:string[] = [];
  if (target!=='*' && item.targetExisted) {
    try { io.readRegular(path.join(project,safeFile(target,io.layout.directories)),131072); } catch { stalePaths.push(target); }
  }
  for (const input of item.inputs) {
    try {
      const file = input.fixtureKey ? path.join(io.open(project).root,'fixtures',caseId,input.fixtureKey) :
        path.join(project,safeFile(input.path,io.layout.directories));
      const {bytes,mode} = io.readRegularBytes(file,1024*1024);
      if (digest(bytes) !== input.sha256 || (!input.fixtureKey && !!(mode&0o111)!==input.executable)) stalePaths.push(input.path);
    } catch { stalePaths.push(input.path); }
  }
  return {caseId,revision,title,tags,caseType,target,status,health:stalePaths.length?'stale':'ready',stalePaths};
}

type Inputs=ReturnType<typeof collectInputs>;
function prepareInputs(io:AssetFiles, item:EvaluationCase, names:string[], ws:Workspace, expected?:SkillEvaluation['inputs']) {
  const candidate = {project:ws.project,target:item.target,baseline:null,candidate:'',dependencies:[],activationVersion:1};
  const files = collectInputs(io, candidate,names,undefined,io.layout.directories);
  if (expected && (files.length!==expected.length || expected.some(old=>!files.some(file=>file.path===old.path &&
    file.sha256===old.sha256 && (!('executable' in old) || old.executable===file.executable))))) throw conflict('Case source inputs changed.');
  return files;
}

function freezeInputs(io:AssetFiles, item:EvaluationCase,ws:Workspace,files:Inputs) {
  if (item.inputMode==='frozen_fixture' && files.length) {
    const dir = io.privateDirectory(path.join(ws.root,'fixtures',item.caseId));
    for (const file of files) {
      const dest = path.join(dir,file.sha256);
      if (!io.stat(dest,{throwIfNoEntry:false})) io.atomicWrite(dest,file.bytes,0o600);
      if (digest(io.readRegularBytes(dest,1024*1024).bytes)!==file.sha256) throw storageError();
    }
  }
}

function fromRequest(io:AssetFiles, request:Extract<Request,{action:'case_save'}>,ws:Workspace,taskInputs:TaskInputs,verified?:CaseSource) {
  const {fromTaskId,fromEvaluationId,fromSkillEvaluationId,title,tags,source} = request;
  if (request.fromRunId&&!fromEvaluationId || [fromEvaluationId,fromSkillEvaluationId,fromTaskId].filter(Boolean).length>1) throw invalid('Choose one source.');
  const now = new Date().toISOString();
  const item:EvaluationCase = {project:ws.project,caseId:randomUUID(),revision:'',status:'active',title,tags:tags??[],
    caseType:request.caseType ?? (request.probes?'skill_trigger':'task'),target:request.target??'*',createdAt:now,updatedAt:now,
    origin:request.origin??(source?'correction':'manual'),targetExisted:false,inputMode:request.inputMode??'workspace_ref',
    provenance:{source},inputs:[],requires:request.requires,prompt:request.prompt,criteria:request.criteria,blind:request.blind,probes:request.probes};
  let files=request.files??[], expected:SkillEvaluation['inputs']|undefined;
  if (fromTaskId) {
    if (request.prompt || source || request.probes || request.caseType==='skill_trigger' ||
        request.inputMode==='workspace_ref') throw invalid('Use the recorded task prompt and inputs.');
    const task=taskInputs(ws.project,fromTaskId);
    // A native turn has a trace but no input snapshot. Only explicitly named
    // workspace files may accompany it. Never replace a manual task's inputs.
    if (files.length && (task.origin!=='agent'||task.inputs.length))
      throw invalid('Use the recorded task inputs.');
    item.prompt=task.prompt;
    item.provenance={taskId:fromTaskId};
    item.origin='task';
    item.inputMode='frozen_fixture';
    validateDraft(io.layout,{...item,files:files.length?files:task.inputs.map(input=>input.path)});
    if (item.target!=='*') item.targetExisted=inspectTarget(io, ws.project,item.target).baseline!==null;
    return {item,inputs:files.length?prepareInputs(io,item,files,ws):task.inputs};
  }
  if (fromEvaluationId || fromSkillEvaluationId) {
    if (!verified || verified.project!==ws.project ||
        request.fromRunId && (verified.kind!=='task'||verified.trial.runId!==request.fromRunId) ||
        verified.evaluationId!==(verified.kind==='task'?fromEvaluationId:fromSkillEvaluationId) ||
        request.target && request.target!==verified.target || request.caseType && request.caseType!==verified.kind)
      throw invalid('The Case must match the verified evaluation source.');
    item.target=verified.target;
    item.caseType=verified.kind;
    if (verified.kind==='task') {
      item.origin='evaluation';
      item.provenance={trial:verified.trial};
      item.prompt=verified.prompt;
      item.requires=verified.requires;
      item.criteria=verified.criteria;
      item.blind=verified.blind;
      if (item.inputMode==='frozen_fixture' && !verified.fixture) throw conflict('Missing trial inputs.');
    } else {
      item.origin='skill_evaluation';
      item.provenance={evaluationId:verified.evaluationId};
      item.probes=verified.probes;
    }
    expected=verified.inputs;
    files=expected.map(i=>i.path);
  }
  validateDraft(io.layout,{...item,files},source?.path);
  if (item.target!=='*') item.targetExisted=inspectTarget(io, ws.project,item.target).baseline!==null;
  return {item,inputs:verified?.kind==='task' && item.inputMode==='frozen_fixture'
    ? verified.fixture! : prepareInputs(io, item,files,ws,expected)};
}

export function caseAction(io:AssetFiles, request:Request,taskInputs:TaskInputs,authorize:Authorize,verified?:CaseSource):CaseResult {
  const ws=io.open(request.project);
  outsideProject(io, ws.project);
  const project=ws.project;
  return io.lock(ws.root,()=>{
    const {dir,files:locations,items}=load(io, ws);
    const result:CaseResult={kind:'case',project,workspace:ws.root,cases:[]};
    if (items.filter(i=>i.caseType==='task' && i.status==='active').length>15) result.hint='REVIEW_CASE_COUNT';
    if (request.action==='suite_create') {
      const {suiteId:id,caseIds}=request;
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(id)||new Set(caseIds).size!==caseIds.length) throw invalid('Invalid suite or duplicate case.');
      const selected=caseIds.map(key=>items.find(i=>i.caseId===key&&i.status==='active'));
      if (!selected.length || selected.some(i=>!i)) throw new CoreError('NO_MATCHING_CASES','Select active Cases.');
      const text=dump({id,caseIds});
      const previous=findSuite(io,project,id);
      if (previous && previous.text!==text) throw conflict('Suite already exists.');
      authorize({operation:'suite.create',effects:['asset'],project,details:{id,caseIds}});
      if (!previous) io.publishImmutable(ws.root,path.join(ws.root,'suites',id+'.yaml'),text);
      return {...result,suite:{id,revision:digest(text)},cases:selected.map(i=>caseHealth(io,i!))};
    }
    if (request.action==='case_list') {
      result.cases=items.filter(i=>(!request.status || i.status===request.status) && (!request.target || i.target===request.target) &&
        (!request.caseType || i.caseType===request.caseType) && request.tags?.every(t=>i.tags.includes(t))!==false).map(item=>caseHealth(io,item));
      return result;
    }
    let item:EvaluationCase;
    let inputs:Inputs|undefined;
    if (request.action==='case_save') {
      if (items.length>=64) throw new CoreError('RESOURCE_LIMIT','Case limit reached.');
      ({item,inputs}=fromRequest(io, request,ws,taskInputs,verified));
    } else {
      const current=items.find(i=>i.caseId===request.caseId);
      if (!current) throw invalid('Unknown Case.');
      if (request.action==='case_get') return {...result,item:current,cases:[caseHealth(io, current)]};
      if (request.revision!==current.revision) throw conflict('Review the latest Case revision.');
      if (request.action==='case_export') {
        const text=JSON.stringify(current,null,2);
        const dest=request.destination;
        const dir=path.dirname(dest);
        let validParent=false;
        try { validParent=dir===io.canonical(dir)&&io.stat(dir).isDirectory(); }
        catch { throw invalid('Choose an existing export directory.'); }
        if (!path.isAbsolute(dest) || !dest.endsWith('.json') || !validParent ||
          io.stat(dest,{throwIfNoEntry:false})) {
          throw invalid('Choose a new JSON file in an existing directory.');
        }
        authorize({effects:['export'],project,operation:'case.export',details:request});
        io.writeNewFile(dest,text+'\n');
        return {...result,exportPath:dest};
      }
      item={...current,updatedAt:new Date().toISOString()};
      if (request.action==='case_archive') item.status='archived';
      else {
        const names=current.inputs.map(i=>i.path);
        if (request.action==='case_update') {
          for (const k of ['requires','prompt','criteria','title','tags','blind','probes','target'] as const) {
            if (request[k]!==undefined) Object.assign(item,{[k]:request[k]});
          }
          if (request.target) item.targetExisted=item.target!=='*' && inspectTarget(io, project,item.target).baseline!==null;
        }
        item.inputMode=request.inputMode??item.inputMode;
        const files=request.action==='case_update' && request.files ? request.files : names;
        validateDraft(io.layout,{...item,files},item.provenance?.source?.path);
        if (request.action==='case_refresh' || files!==names || item.inputMode!==current.inputMode) inputs=prepareInputs(io, item,files,ws);
      }
    }
    if (inputs) {
      item.inputs=inputIdentities(inputs);
      if (item.inputMode==='frozen_fixture') for (const input of item.inputs) input.fixtureKey=input.sha256;
    }
    const {caseId,project:_,revision:previous,...fields}=item;
    const text=dump({id:caseId,...fields},{schema:JSON_SCHEMA,noRefs:true,lineWidth:-1});
    item.revision=digest(text);
    parseCase(io.layout,text,project);
    const {createdAt,updatedAt,...review}=fields;
    authorize({effects:['asset'],project,operation:request.action.replace('_','.'),details:{request,review}});
    if (inputs) freezeInputs(io, item,ws,inputs);
    result.item=item;
    result.cases=[caseHealth(io, item)];
    if (!isCaseResult(result)) throw invalid('Invalid Case definition.');
    const file=locations.get(caseId);
    if (file) {
      io.atomicWrite(file,text,0o600,()=>{
        if (digest(io.readRegular(file,2*1024*1024).text)!==previous) throw conflict('Case changed during edit.');
      });
    } else {
      io.publishImmutable(ws.root,path.join(dir,workspaceSlug(item.title)+'-'+caseId+'.yaml'),text);
    }
    return result;
  },true);
}
