import {resolve} from 'node:path';
import {CoreError} from '@wombat/protocol';
import {t} from '@wombat/protocol/locale';
import type {Result} from './composition/index.js';
export const OUTPUT_BYTES = 2 * 1024 * 1024;

const clean=(text:string)=>text.replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,'');
const identity=['health','stalePaths','handoff','runId','runs','evaluationId','minimum','estimated','allowed','outcome','code','message','recovery','plan','suiteRunId','run','outcomes','omitted','explorationId','kind','caseId','taskId','lessonId','revision','status','reason','gap','failed','id','state','complete','passRate','unit','planned','executed','conclusive','unconfirmed'];
export function executionExit(status:Result<unknown>['status']) {
  return status==='failed'||status==='blocked'||status==='partial'?1:0;
}
function project(data:unknown,fields?:Set<string>) {
  if (!fields||!data||typeof data!=='object') return data;
  const row=Object.fromEntries(Object.entries(data).filter(([key])=>fields.has(key)));
  if (fields.has('id') && !('id' in row) && 'caseId' in data) row.id=data.caseId;
  return row;
}
function describe(row:unknown) {
  if (!row||typeof row!=='object') return String(row);
  return Object.entries(row).filter(([,v])=>v!==undefined).map(([key,v])=>key+' '+(v===null?'N/A':typeof v==='object'?JSON.stringify(v):v)).join('  ');
}

export function commandText(args:string[]) {
  const quote=(arg:string)=>/^[\w./:-]+$/.test(arg)?arg:"'"+arg.replaceAll("'","'\\''")+"'";
  return ['wombat',...args.map(quote)].join(' ');
}
function nextStep(result:Result<unknown>,project?:string) {
  const recovery=result.status==='failed'&&result.data&&typeof result.data==='object'&&'code' in result.data&&result.data.code==='NO_MATCHING_CASES';
  const step=recovery?{operation:'case.list'}:result.next;
  if (!step) return;
  const [action,...verbs]=step.operation.split('.');
  const args=step.arguments??[...verbs,...step.id?[step.id]:[],
    ...step.runId?['--run',step.runId]:[],...step.continueToken?['--continue',step.continueToken]:[]];
  return {...step,actor:'caller',action,arguments:[...args,...project?['--project',resolve(project)]:[]]};
}

export function printResult(result:Result<unknown>,json:boolean,fields?:Set<string>,jsonl=false,detail=true,selectedProject?:string) {
  const next=nextStep(result,selectedProject);
  const header={outputVersion:1,status:result.status,summary:result.summary,next,...'budget' in result?{budget:result.budget}:{}};
  const more=next && (next.arguments.length||next.operation==='case.list')
    ?'\n'+commandText([next.action,...next.arguments]):'';
  const array=Array.isArray(result.data)?result.data:undefined;
  const matched=array?.length??0;
  const data:unknown[]=[];
  let bytes=Buffer.byteLength(JSON.stringify(header))+1024;
  for (const entry of array??[]) {
    const row=project(entry,fields);
    bytes+=Math.max(Buffer.byteLength(JSON.stringify(row)),Buffer.byteLength(describe(row)))+2;
    if (bytes>OUTPUT_BYTES||!json&&!jsonl&&data.length>=20) break;
    data.push(row);
  }
  const meta={matched,returned:data.length,complete:data.length===matched,omitted:matched-data.length};
  const selected=array?data:project(result.data,fields);
  let output:string;
  if (jsonl) output=[...data.map(row=>JSON.stringify(row)),JSON.stringify({...header,kind:'meta',...meta})].join('\n');
  else if (json) output=JSON.stringify({...header,data:selected,...array?{meta}:{}});
  else {
    const rows=array?data:detail&&selected&&result.status!=='failed'?[selected]:[];
    const lines=rows.map(row=>describe(row));
    if (meta.omitted) lines.push(t('cli.native.omitted',{count:String(meta.omitted)}));
    output=clean([result.summary,...lines].join('\n')+more);
    if (output.length>8192) output=clean(output.slice(0,7900)+'…\n'+t('cli.native.more')+more);
  }
  if (!array&&json&&Buffer.byteLength(output)+1>OUTPUT_BYTES) {
    const record=selected&&typeof selected==='object'?Object.entries(selected):[];
    const references=Object.fromEntries(record.filter(([key])=>identity.includes(key)||key.endsWith('Id')||key==='reportPath')
      .filter(([,value])=>typeof value==='string'||typeof value==='number'));
    output=JSON.stringify({...header,summary:header.summary.slice(0,1024),data:references,meta:{complete:false,reason:'OUTPUT_LIMIT'}});
  }
  if (Buffer.byteLength(output)+1>OUTPUT_BYTES) throw new CoreError('OUTPUT_LIMIT','OUTPUT_LIMIT');
  process.stdout.write(output+'\n');
}
