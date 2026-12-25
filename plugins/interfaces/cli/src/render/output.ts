import {cliErrorOutput} from './cli-error.js';
import {commandText} from '../commands/command.js';
import {terminal} from '../session.js';
import {resolve} from 'node:path';
import {CoreError} from '@wombat/runtime/contracts';
import {label,t} from '../copy/index.js';
import type {Result} from '../ports.js';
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
function fieldValue(key:string,value:unknown){
  if(value===null)return t(key==='passRate'?'cli.catalog.rateUnknown':'cli.field.unknown');
  if(key==='passRate'&&typeof value==='number')return Math.round(value*100)+'%';
  if(typeof value==='boolean')return t(value?'cli.field.yes':'cli.field.no');
  if(typeof value==='string'&&['state','status','execution','verdict','unit','side','outcome','caseType','kind','health'].includes(key))
    return label(value);
  return typeof value==='object'?JSON.stringify(value):value;
}

function describe(row:unknown,localized=false) {
  if (!row||typeof row!=='object') return String(row);
  return Object.entries(row).filter(([,v])=>v!==undefined).map(([key,v])=>localized?
    label(key,'field')+' '+fieldValue(key,v):key+' '+(v===null?'N/A':typeof v==='object'?JSON.stringify(v):v)).join('  ');
}

function nested(value:unknown,indent:string):string{
  if(value===null||typeof value!=='object')return String(fieldValue('',value));
  if(Array.isArray(value))return value.map(row=>nested(row,indent)).join('\n');
  const fields=Object.entries(value).filter(([,v])=>v!==undefined&&(!Array.isArray(v)||v.length));
  const head=fields.filter(([,v])=>!v||typeof v!=='object').map(([k,v])=>label(k,'field')+' '+fieldValue(k,v));
  const body=fields.filter(([,v])=>v&&typeof v==='object').map(([k,v])=>
    indent+label(k,'field')+'\n'+nested(v,indent+'  '));
  return [...head.length?[indent+head.join(' · ')]:[],...body].join('\n');
}

function humanRecord(row:unknown,compact:boolean){
  if(!compact||!row||typeof row!=='object')return describe(row,true);
  const entries=Object.entries(row).filter(([,v])=>v!==undefined);
  const record:Record<string,unknown>=Object.fromEntries(entries);
  const lines:string[]=[];
  const isReport='passRate' in record&&'execution' in record;
  const {verdict,planned,executed,unconfirmed}=record;
  const hasCounts=isReport&&typeof verdict==='string'&&typeof planned==='number'&&
    typeof executed==='number'&&typeof unconfirmed==='number';
  if(hasCounts)lines.push(t('cli.catalog.reportDetail',{verdict:label(verdict),planned,executed,unknown:unconfirmed}));
  for(const [key,value] of entries){
    if(isReport&&['execution','passRate'].includes(key))continue;
    if(hasCounts&&['verdict','planned','executed','unconfirmed'].includes(key))continue;
    if(isReport&&key==='state'&&record.execution===value)continue;
    if(Array.isArray(value)&&!value.length)continue;
    if(key==='regressions')continue;
    if(value&&typeof value==='object')lines.push(label(key,'field')+'\n'+nested(value,'  '));
    else lines.push(label(key,'field')+'  '+fieldValue(key,value));
  }
  return lines.join('\n');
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
  const header={outputVersion:1,status:result.status,summary:result.summary,next,...'references' in result?{references:result.references}:{},...'budget' in result?{budget:result.budget}:{}};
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
    const lines=rows.map(row=>humanRecord(row,!array&&!fields));
    if (meta.omitted) lines.push(t('cli.catalog.omitted',{count:String(meta.omitted)}));
    output=clean([result.summary,...lines].join('\n')+more);
    if (output.length>8192) output=clean(output.slice(0,7900)+'…\n'+t('cli.catalog.more')+more);
  }
  if (!array&&json&&Buffer.byteLength(output)+1>OUTPUT_BYTES) {
    const record=selected&&typeof selected==='object'?Object.entries(selected):[];
    const references=Object.fromEntries(record.filter(([key])=>identity.includes(key)||key.endsWith('Id')||key==='reportPath')
      .filter(([,value])=>typeof value==='string'||typeof value==='number'));
    output=JSON.stringify({...header,summary:header.summary.slice(0,1024),data:references,meta:{complete:false,reason:'OUTPUT_LIMIT'}});
  }
  writeLine(output);
}

function writeLine(text:string){
  if(Buffer.byteLength(text)+1>OUTPUT_BYTES)throw new CoreError('OUTPUT_LIMIT','OUTPUT_LIMIT');
  terminal().stdout.write(text+'\n');
}

export function writeOutput(value:unknown,json=true){
  writeLine(json?JSON.stringify(value):clean(String(value)));
}

export function printFailure(error:unknown,signal:AbortSignal,json:boolean,context?:{project?:string}){
  const response=cliErrorOutput(error,signal.aborted);
  const {error:failure}=response;
  if(context)printResult({status:'failed',summary:failure.message,data:failure},json,undefined,false,false,context.project);
  else if(json)writeOutput(response);
  else terminal().stderr.write(failure.message+'\n');
  return failure.code==='CANCELLED'?130:1;
}
