import { workspaceTarget } from '../../infra/workspace-target.js';
import { randomUUID } from 'node:crypto';
import { lstatSync, realpathSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { CoreError, validateHarnessResult } from '@wombat/protocol';
import type { AgentRequest, CaseResult, EvaluationCase, SkillEvaluation } from '@wombat/protocol';
import { object } from '../../infra/workspace-inventory.js';
import { atomicWrite, dataRoot, digest, privateDirectory, readChecked, readRegular, readRegularBytes, saveChecked,
  storageError, withWorkspaceLock, wombatWorkspace, workspaceSlug, writeNewFile } from '../../infra/workspace-files.js';
import { conflict, invalid, readEvaluation, uuid } from './records.js';
import { baselineSnapshot, validateCriterion } from './task-plan.js';
import { collectInputs, inputIdentities, outsideProject, safeFile } from './task-files.js';

type Request = Extract<AgentRequest['params'],{action:'case_save'|'case_get'|'case_list'|'case_update'|'case_archive'|'case_refresh'|'case_export'}>;
export type Draft = NonNullable<CaseResult['draft']>;
type Workspace = ReturnType<typeof wombatWorkspace>;
type Link = {caseId:string;revision:string;file:string};
const hash = (item:EvaluationCase) => digest(JSON.stringify({...item,revision:''}));
const canonical = (name:string) => name.normalize('NFC').toLowerCase();

export function skillRecord(id:string):SkillEvaluation {
  if (!uuid.test(id)) throw invalid('Invalid Skill evaluation ID.');
  const file = path.join(dataRoot('skill-evaluations-v1',false),id+'.json');
  let raw:unknown;
  try { raw=JSON.parse(readRegular(file,2*1024*1024).text); } catch {throw storageError();}
  if (!validateHarnessResult(raw) || raw.kind !== 'skill_evaluation' || raw.evaluationId !== id || raw.reportPath !== file) throw storageError();
  return raw;
}

function load(ws:Workspace) {
  const dir = path.join(ws.root,'cases');
  const index = path.join(dir,'index.json');
  if (!lstatSync(index,{throwIfNoEntry:false})) {
    if (readdirSync(dir).some(file=>file.endsWith('.json'))) throw storageError();
    return {index,links:[] as Link[],items:[] as EvaluationCase[]};
  }
  const raw = readChecked(index);
  if (!object(raw) || raw.version !== 1 || raw.project !== ws.project || !Array.isArray(raw.links) || raw.links.length>64) throw storageError();
  const links:Link[] = [];
  const items:EvaluationCase[] = [];
  for (const row of raw.links) {
    if (!object(row) || typeof row.file !== 'string' || !/^[a-z0-9-]+\.json$/.test(row.file)) throw storageError();
    const entry = readChecked(path.join(dir,row.file));
    const result = {kind:'case',project:ws.project,cases:[],item:entry};
    if (!validateHarnessResult(result) || result.kind!=='case' || !result.item) throw storageError();
    const item = result.item;
    if (!uuid.test(item.caseId) || item.caseId !== row.caseId || item.project !== ws.project ||
        item.revision !== row.revision || hash(item)!==item.revision || items.some(i=>i.caseId===item.caseId)) throw storageError();
    items.push(item);
    links.push({caseId:item.caseId,revision:item.revision,file:row.file});
  }
  return {index,links,items};
}

export function caseSnapshot(project:string) {
  const ws = wombatWorkspace(project);
  return withWorkspaceLock(ws.root,()=>load(ws).items,true);
}

export function validateDraft(draft:Draft,source?:string) {
  if (!draft.title.trim() || draft.tags?.some(tag=>!tag.trim())) throw invalid('Choose a title and nonempty tags.');
  if (source) safeFile(source);
  const target = draft.target;
  if (target !== '*' && !workspaceTarget(target)) throw invalid('Invalid Case target.');
  const files = (draft.files ?? []).map(safeFile).map(canonical);
  if (new Set(files).size!==files.length || files.includes(canonical(target)) || (source && files.includes(canonical(source)))) throw invalid('Conflicting Case inputs.');
  if (draft.caseType==='skill_trigger') {
    const probes = draft.probes ?? [];
    if (!target.endsWith('/SKILL.md') || draft.inputMode==='frozen_fixture' || draft.prompt || draft.criteria || draft.blind ||
      !probes.length || new Set(probes.map(p=>p.id)).size!==probes.length ||
      new Set(probes.map(p=>p.prompt.trim())).size!==probes.length || probes.some(p=>!p.id.trim() || !p.prompt.trim() || !p.split)) {
      throw invalid('Supply distinct probes with explicit splits for a native Skill.');
    }
  } else {
    if (!draft.prompt?.trim() || !draft.criteria?.length || draft.probes ||
      new Set(draft.criteria.map(c=>c.id)).size!==draft.criteria.length) throw invalid('Supply a task and distinct criteria.');
    const paths = new Set<string>();
    for (const rule of draft.criteria) {
      validateCriterion(rule,target);
      if (rule.kind !== 'command') paths.add(rule.path);
    }
    if (paths.size>4 || draft.blind && (!paths.has(draft.blind.path) || draft.blind.dimensions.some(d=>!d.trim()))) throw invalid('Invalid Case artifacts.');
  }
}

export function caseHealth(item:EvaluationCase):CaseResult['cases'][number] {
  const {project,target,caseId,revision,title,tags,caseType,status} = item;
  const stalePaths:string[] = [];
  if (target!=='*' && item.targetExisted) {
    try { readRegular(path.join(project,safeFile(target)),131072); } catch { stalePaths.push(target); }
  }
  for (const input of item.inputs) {
    try {
      const file = input.fixtureKey ? path.join(wombatWorkspace(project).root,'fixtures',caseId,input.fixtureKey) :
        path.join(project,safeFile(input.path));
      const {bytes,mode} = readRegularBytes(file,1024*1024);
      if (digest(bytes) !== input.sha256 || (!input.fixtureKey && !!(mode&0o111)!==input.executable)) stalePaths.push(input.path);
    } catch { stalePaths.push(input.path); }
  }
  return {caseId,revision,title,tags,caseType,target,status,health:stalePaths.length?'stale':'ready',stalePaths};
}

function saveInputs(item:EvaluationCase, names:string[], ws:Workspace, expected?:SkillEvaluation['inputs']) {
  const candidate = {project:ws.project,target:item.target==='*'?'AGENTS.md':item.target,baseline:null,candidate:'',dependencies:[],activationVersion:1};
  const files = collectInputs(candidate,names);
  if (expected && (files.length!==expected.length || expected.some(old=>!files.some(file=>file.path===old.path &&
    file.sha256===old.sha256 && (!('executable' in old) || old.executable===file.executable))))) throw conflict('Case source inputs changed.');
  item.inputs = inputIdentities(files);
  if (item.inputMode==='frozen_fixture') {
    const dir = privateDirectory(path.join(ws.root,'fixtures',item.caseId));
    for (const [i,file] of files.entries()) {
      const dest = path.join(dir,file.sha256);
      if (!lstatSync(dest,{throwIfNoEntry:false})) atomicWrite(dest,file.bytes,0o600);
      if (digest(readRegularBytes(dest,1024*1024).bytes)!==file.sha256) throw storageError();
      item.inputs[i].fixtureKey=file.sha256;
    }
  }
}

function fromRequest(request:Extract<Request,{action:'case_save'}>,ws:Workspace,skillProject:(id:string,rev:string)=>string) {
  const {fromEvaluationId,fromSkillEvaluationId,title,tags,source} = request;
  if (fromEvaluationId && fromSkillEvaluationId) throw invalid('Choose one source.');
  const now = new Date().toISOString();
  const item:EvaluationCase = {project:ws.project,caseId:randomUUID(),revision:'',status:'active',title,tags:tags??[],
    caseType:request.caseType ?? (request.probes?'skill_trigger':'task'),target:request.target??'*',createdAt:now,updatedAt:now,
    origin:request.origin??(source?'correction':'manual'),targetExisted:false,inputMode:request.inputMode??'workspace_ref',
    provenance:{source},inputs:[],prompt:request.prompt,criteria:request.criteria,blind:request.blind,probes:request.probes};
  let files=request.files??[], expected:SkillEvaluation['inputs']|undefined;
  if (fromEvaluationId) {
    const record=readEvaluation(fromEvaluationId);
    const {plan}=record;
    if (plan.project!==ws.project || !record.runs.some(run=>run.status==='completed')) throw invalid('Select a completed evaluation from this project.');
    Object.assign(item,{caseType:'task',origin:'evaluation',provenance:{evaluationId:fromEvaluationId},target:plan.target,
      prompt:record.request.prompt,criteria:plan.criteria,blind:plan.blind});
    expected=plan.inputs;
    files=expected.map(i=>i.path);
  } else if (fromSkillEvaluationId) {
    const r=skillRecord(fromSkillEvaluationId);
    if ((r.project??skillProject(r.changeId,r.revision))!==ws.project || !r.completed || !item.probes?.length || r.cases.length!==item.probes.length ||
        r.cases.some(c=>!item.probes?.some(p=>p.id===c.id && p.kind===c.kind && (!c.split || c.split===p.split) && digest(p.prompt)===c.promptSha256))) {
      throw invalid('Resubmit all original probes from a completed Skill evaluation.');
    }
    Object.assign(item,{caseType:'skill_trigger',origin:'skill_evaluation',provenance:{evaluationId:fromSkillEvaluationId},target:r.target});
    expected=r.inputs;
    files=expected.map(i=>i.path);
  }
  validateDraft({...item,files},source?.path);
  if (item.target!=='*') item.targetExisted=baselineSnapshot(ws.project,item.target).baseline!==null;
  saveInputs(item,files,ws,expected);
  return item;
}

export function caseAction(request:Request,skillProject:(id:string,rev:string)=>string):CaseResult {
  const ws=wombatWorkspace(request.project);
  outsideProject(ws.project);
  const project=ws.project;
  return withWorkspaceLock(ws.root,()=>{
    const {index,links,items}=load(ws);
    const result:CaseResult={kind:'case',project,workspace:ws.root,cases:[]};
    if (items.filter(i=>i.caseType==='task' && i.status==='active').length>15) result.hint='REVIEW_CASE_COUNT';
    if (request.action==='case_list') {
      result.cases=items.filter(i=>(!request.status || i.status===request.status) && (!request.target || i.target===request.target) &&
        (!request.caseType || i.caseType===request.caseType) && request.tags?.every(t=>i.tags.includes(t))!==false).map(caseHealth);
      return result;
    }
    let item:EvaluationCase;
    if (request.action==='case_save') {
      if (items.length>=64) throw new CoreError('RESOURCE_LIMIT','Case limit reached.');
      item=fromRequest(request,ws,skillProject);
    } else {
      const current=items.find(i=>i.caseId===request.caseId);
      if (!current) throw invalid('Unknown Case.');
      if (request.action==='case_get') return {...result,item:current,cases:[caseHealth(current)]};
      if (request.revision!==current.revision) throw conflict('Review the latest Case revision.');
      if (request.action==='case_export') {
        validateDraft(request.redacted);
        const text=JSON.stringify(request.redacted,null,2);
        const dest=request.destination;
        const dir=path.dirname(dest);
        let validParent=false;
        try { validParent=dir===realpathSync(dir)&&lstatSync(dir).isDirectory(); }
        catch { throw invalid('Choose an existing export directory.'); }
        if (!request.confirmed || !path.isAbsolute(dest) || !dest.endsWith('.json') || !validParent ||
          lstatSync(dest,{throwIfNoEntry:false}) || /(?:[A-Za-z]:[\\/]|(?:^|["\s])\/|~\/|sk-|gh[pousr]_|AKIA|bearer|password|private key|api[_-]?key|token\s*[:=]|@)/im.test(text) ||
          [current.prompt,...current.probes?.map(p=>p.prompt)??[]].some(p=>p && text.includes(JSON.stringify(p).slice(1,-1)))) {
          throw invalid('Choose a new JSON file and provide a redacted copy without private prompts, credentials or absolute paths.');
        }
        writeNewFile(dest,text+'\n');
        return {...result,exportPath:dest};
      }
      item={...current,updatedAt:new Date().toISOString()};
      if (request.action==='case_archive') item.status='archived';
      else {
        const names=current.inputs.map(i=>i.path);
        if (request.action==='case_update') {
          for (const k of ['prompt','criteria','title','tags','blind','probes','target'] as const) {
            if (request[k]!==undefined) Object.assign(item,{[k]:request[k]});
          }
          if (request.target) item.targetExisted=item.target!=='*' && baselineSnapshot(project,item.target).baseline!==null;
        }
        item.inputMode=request.inputMode??item.inputMode;
        const files=request.action==='case_update' && request.files ? request.files : names;
        validateDraft({...item,files},item.provenance?.source?.path);
        if (request.action==='case_refresh' || files!==names || item.inputMode!==current.inputMode) saveInputs(item,files,ws);
      }
    }
    item.revision=hash(item);
    result.item=item;
    result.cases=[caseHealth(item)];
    if (!validateHarnessResult(result)) throw invalid('Invalid Case definition.');
    const file=workspaceSlug(item.title)+'-'+item.caseId.slice(0,8)+'-'+item.revision.slice(0,12)+'.json';
    saveChecked(path.join(path.dirname(index),file),item);
    saveChecked(index,{version:1,project,links:[...links.filter(l=>l.caseId!==item.caseId),{caseId:item.caseId,revision:item.revision,file}]});
    return result;
  },true);
}
