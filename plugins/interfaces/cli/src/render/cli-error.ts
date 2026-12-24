import {CoreError} from '@wombat/runtime/contracts';
import {t} from '../copy/index.js';

// Only expose workspace-relative locations from a dependency failure.
// Raw errors may include host paths or content from untrusted files.
function dependencyLocation(value:unknown) {
  if (!value || typeof value!=='object') return;
  const {source,line,path,reason}=value as Record<string,unknown>;
  const relative=(name:unknown):name is string=>typeof name==='string' && name.length<=256 &&
    !/[\x00-\x1f\x7f-\x9f\\:\u2028-\u202e\u2066-\u2069]/.test(name) &&
    name.split('/').every(part=>part && part!=='.' && part!=='..');
  if (!relative(source) || !(reason==='missing'||reason==='unverified'||reason==='restricted'||reason==='limit')) return;
  return {source,reason,line:typeof line==='number' && Number.isSafeInteger(line) && line>0?line:undefined,
    path:reason!=='restricted' && relative(path)?path:undefined};
}

export function cliErrorOutput(
  error: unknown,
  cancelled = false,
){
  const code = cancelled
    ? "CANCELLED"
    : error instanceof CoreError && /^[A-Z][A-Z0-9_]{0,63}$/.test(error.code)
      ? error.code
      : "INTERNAL_ERROR";
  const recovery = code === 'INVALID_ARGUMENT' ? 'read_help'
    : ['RESOURCE_LIMIT','OUTPUT_LIMIT','INPUT_LIMIT'].includes(code) ? 'narrow_query'
    : ['CODEX_UNAVAILABLE','SKILL_RUNTIME_MISMATCH','SKILL_RESOURCE_CHANGED'].includes(code) ? 'check_setup'
    : code === 'CANCELLED' ? 'none' : 'inspect_state';
  let message = t(
    code === "INVALID_ARGUMENT"
      ? "cli.catalog.invalid"
      : recovery === "narrow_query"
        ? "cli.agent.resource"
        : code === "CANCELLED"
          ? "common.cancelled"
          : "cli.agent.failure",
    { code },
  );
  const data=error instanceof CoreError?error.details:undefined;
  const info:Record<string,unknown>=data&&typeof data==='object'?Object.fromEntries(Object.entries(data)):{};
  const safe=(value:unknown)=>typeof value==='string'&&/^[a-zA-Z0-9_.-]{1,80}$/.test(value)?value:'?';
  if(code==='AUTHORIZATION_REQUIRED'&&info.field==='--delegate')message=t('cli.verify.delegate');
  if(code==='AUTHORIZATION_REQUIRED'&&info.field==='--confirm')message=t('cli.verify.confirm');
  switch(code){
    case 'UPDATE_UNSUPPORTED':message=t('cli.update.unsupported',{value:safe(info.value)});break;
    case 'UPDATE_DOWNLOAD_FAILED':message=t('cli.update.downloadFailed',{value:safe(info.value)});break;
    case 'UPDATE_EXTRACT_FAILED':message=t('cli.update.extractFailed',{value:'tar'});break;
    case 'UPDATE_DOWNLOAD_TOO_LARGE':message=t('cli.update.downloadTooLarge');break;
    case 'UPDATE_INVALID_ARCHIVE':message=t('cli.update.invalidArchive');break;
    case 'UPDATE_NOT_MANAGED':message=t('cli.update.notManaged');break;
    case 'UPDATE_NOT_CURRENT':message=t('cli.update.notCurrent');break;
    case 'UPDATE_INVALID_METADATA':message=t('cli.update.invalidMetadata');break;
    case 'UPDATE_INVALID_CHECKSUM':message=t('cli.update.invalidChecksum');break;
    case 'UPDATE_SWITCH_FAILED':message=t('cli.update.switchFailed');break;
    case 'UPDATE_BUSY':message=t('cli.update.busy');break;
    case 'UPDATE_RECOVERY':message=t('cli.update.recovery');break;
    case 'UPDATE_TIMEOUT':message=t('cli.update.timeout');break;
  }
  if (code==='NO_MATCHING_CASES') message=t('cli.catalog.cases')+(Array.isArray(info.missing)?' '+info.missing.slice(0,64).map(safe).join(', '):'');
  if (code==='INVALID_DEFINITION') message=t('cli.catalog.field',{field:safe(info.field)});
  if (code==='POLICY_DENIED') message=t('cli.catalog.policy',{step:safe(info.operation)+' / '+safe(info.effect)});
  if (code==='CHECK_NOT_FOUND') message=t('cli.diagnosis.error.check');
  if (code==='FINDING_NOT_FOUND') message=t('cli.diagnosis.error.missingFinding');
  if (code==='CHECK_CONFLICT') message=t('cli.diagnosis.error.changed');
  if (code==='HISTORY_REQUIRED') message=t('cli.diagnosis.historyRequired');
  if (code==='BEHAVIOR_REQUIRED') message=t('cli.diagnosis.behaviorRequired');
  if (code==='INVALID_RECORD') message=t('cli.catalog.record');
  if (code==='INCOMPARABLE_RUNS') message=t('cli.catalog.diff');
  if (code==='CHANGE_CONFLICT') message=t('cli.catalog.conflict');
  if (code==='INSUFFICIENT_BUDGET') message=t('cli.catalog.short')+' '+t('cli.catalog.budget',{
    minimum:String(info.minimum??'N/A'),estimated:String(info.estimated??'N/A'),allowed:String(info.allowed??'N/A')});
  const runs=code==='INVALID_ARGUMENT' && info.field==='run' && Array.isArray(info.runs)
    ?info.runs.map(safe):undefined;
  if (runs) message=t('cli.catalog.field',{field:'--run / --run-id'})+' '+runs.join(', ');
  const alternatives=code==='INVALID_ARGUMENT' && info.field==='paths' && Array.isArray(info.alternatives)?
    info.alternatives.filter((name):name is string=>typeof name==='string' && /^[\w.\/-]{1,256}$/.test(name) &&
      !name.startsWith('/') && !name.split('/').includes('..')).slice(0,8):undefined;
  if (alternatives) message=t('cli.task.choosePaths',{component:safe(info.component)})+' '+alternatives.join(', ');
  const dependency=code==='CHANGE_UNVERIFIED'||code==='CHANGE_CONFLICT'||code==='RESOURCE_LIMIT'
    ?dependencyLocation(info.dependency):undefined;
  if (dependency) {
    const {source,line,path,reason}=dependency;
    const location=source+(line?':'+line:'')+(path?' → '+path:'');
    message=t(reason==='limit'?'cli.dependency.limit':reason==='missing'?'cli.dependency.missing':reason==='restricted'?'cli.dependency.restricted':
      'cli.dependency.unverified',{location});
  }
  const failure={code,message,recovery,...dependency?{dependency}:{},...alternatives?{alternatives}:{},...runs?{runs}:{},...code==='INSUFFICIENT_BUDGET'?
    {minimum:info.minimum,estimated:info.estimated,allowed:info.allowed}:{}};
  return {outputVersion:1,status:'failed',summary:message,error:failure};
}
