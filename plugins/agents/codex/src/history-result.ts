import {parseJsonStrict,row} from '@wombat/agent-support';
import {digest} from '@wombat/runtime';
import type {Observation} from '@wombat/workspace';

type Result=Pick<Observation,'output'|'exit'|'durationMs'|'transport'|'acknowledgement'|'nested'|'terminal'|'diagnostic'|'tokens'|'usageRef'>;
const number=(n:unknown)=>Number.isSafeInteger(n)?Number(n):undefined;
const count=(n:unknown)=>typeof n==='number'&&n>=0?number(n):undefined;
const text=(s:unknown)=>typeof s==='string'?s.slice(0,32768):'';

// Keep a closed projection of tool facts, never the output or an arbitrary error message.
export function diagnostic(output:string):Result['diagnostic'] {
  const name=/\bCannot find (?:package|module) ['"]((?:@[a-z0-9_-]{1,40}\/)?[a-z0-9][a-z0-9._-]{0,79})['"]/i.exec(output)?.[1];
  if(name){
    // Keep the kind of importer, never a log-derived file path.
    const skillImporter=/\b(?:imported from|require stack:)\s+[^\n]{0,512}[\\/]skills[\\/][^\\/\s]+[\\/]/im.test(output);
    return {summary:'Missing package',identity:digest(name),packageName:name,skillImporter};
  }
  const missing=/\bCannot find package ((?:@[a-z0-9_-]{1,40}\/)?[a-z0-9][a-z0-9._-]{0,79})[ \t]*$/im.exec(output);
  if(missing)return {summary:'Missing package',identity:digest(missing[1]),packageName:missing[1],skillImporter:false};
  if(/\bactive[ _-]task\b/i.test(output))return {summary:'Active task reported'};
  const code=/\b(?:ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND|ENOENT|EACCES|EPERM|ECONNREFUSED|ETIMEDOUT|ENOTDIR|EEXIST|ENOSPC|EADDRINUSE|EPIPE|EAGAIN)\b/.exec(output)?.[0];
  if(code)return {summary:code};
  // Unknown diagnostics can recur across unrelated prompts. Do not copy raw text.
  const line=output.split(/\r?\n/).find(s=>/\b(?:failed|error|exception|denied|conflict|invalid|not found)\b/i.test(s));
  if(line)return {summary:'Error reported',identity:digest(line.trim())};
}
function terminal(value:unknown){
  if(value==='timed_out'||value==='timeout')return 'timeout';
  if(value==='cancelled'||value==='canceled')return 'cancelled';
  if(value==='blocked')return 'blocked';
}
// A multipart receipt must have exactly one unambiguous payload. A JSON-looking
// string anywhere inside an output or a batch is not a call/result association.
export function receipt(value:unknown):unknown{
  if(!Array.isArray(value)||!value.some(v=>row(v).type==='input_text'))return value;
  if(value.length>8||value.some(v=>row(v).type!=='input_text'||typeof row(v).text!=='string'))return;
  const blocks=value.map(v=>String(row(v).text).trim()).filter(Boolean);
  if(blocks.length===0||blocks.some(s=>s.length>131072))return;
  const result=blocks.pop()!;
  if(blocks.length&&!/^Script completed(?:\r?\nWall time:? \d+(?:\.\d+)? seconds?)?(?:\r?\nOutput:)?$/.test(blocks.join('\n')))return;
  const parsed=parseJsonStrict(result);
  if(!parsed.ok)return;
  const data=row(parsed.value);
  if(!Object.hasOwn(data,'output')||typeof data.output!=='string'||data.session_id!=null&&data.exit_code!=null||
     !Number.isSafeInteger(data.exit_code)&&!Number.isSafeInteger(data.session_id))return;
  return data;
}
function envelope(value:unknown,depth:number,display=false):Result {
  if(depth>5)return {};
  if(Array.isArray(value)){
    const payload=receipt(value);
    if(payload!==value)return envelope(payload,depth+1,true);
    if(value.length===1)return envelope(value[0],depth+1,display);
    return {};
  }
  if(typeof value==='string'){
    const s=value.slice(0,131072).trimStart();
    if(/^[{\[]/.test(s)){
      if(value.length>131072)return {};
      const parsed=parseJsonStrict(s);
      return parsed.ok?envelope(parsed.value,depth+1,display):{};
    }
    const explicit=/^exit_code\s*[=:]\s*(-?\d+)(?=\s|$)/.exec(s);
    if(explicit)return {exit:number(Number(explicit[1])),diagnostic:diagnostic(text(s))};
    const header=/^(?:Chunk ID: [^\n]+\nWall time: [^\n]+\n)?(?:Process exited with code |Exit code: )(-?\d+)(?:\r?\n|$)/.exec(s);
    if(!header)return {acknowledgement:/^(?:Chunk ID: [^\n]+\nWall time: [^\n]+\n)?Process running with session ID \d+/.test(s)};
    const content=s.slice(header[0].length);
    const wall=/^Wall time: (\d+(?:\.\d+)?)\s*(?:seconds?|s)\r?\n/m.exec(header[0])??
      /^Wall time: (\d+(?:\.\d+)?)\s*(?:seconds?|s)\r?\n/.exec(content);
    const durationMs=wall?count(Math.round(Number(wall[1])*1000)):undefined;
    const body=(wall&&content.startsWith(wall[0])?content.slice(wall[0].length):content).replace(/^(?:Original token count: \d+\r?\n)?Output:\s*/,'');
    return combine({exit:number(Number(header[1])),durationMs,diagnostic:diagnostic(text(body))},display?undefined:body,depth);
  }
  const p=row(value),meta=row(p.metadata);
  if(p.type==='text')return envelope(p.text,depth+1,display);
  const exits=new Set([p.exit_code,p.exitCode,meta.exit_code].filter(v=>v!==undefined&&v!==null));
  if(exits.size>1)return {};
  const exit=number(p.exit_code??p.exitCode??meta.exit_code);
  const seconds=p.wall_time_seconds??meta.duration_seconds;
  const durationMs=count(p.duration_ms??p.durationMs)??(typeof seconds==='number'?count(Math.round(seconds*1000)):undefined);
  const child=p.result??p.structuredContent??p.content??p.output??p.stdout;
  const usage=row(p.usage);
  const result:Result={exit,durationMs,terminal:terminal(p.status),acknowledgement:exit===undefined&&p.session_id!=null,
    diagnostic:diagnostic([p.stderr,p.stdout,p.output,p.aggregated_output,p.error].map(text).join('\n')),
    tokens:count(usage.total_tokens),usageRef:typeof usage.id==='string'?usage.id:undefined};
  if(p.isError===true||p.success===false)result.transport='failure';
  if(p.isError===false||p.success===true)result.transport='success';
  // A command can print arbitrary strings. Only unwrap a structured result, not printed log lines.
  if(typeof child==='string'&&(p.type==='exec_command_end'||p.exit_code!==undefined&&child===p.output))return result;
  return combine(result,display?undefined:child,depth);
}
function combine(outer:Result,child:unknown,depth:number):Result{
  if(child==null||outer.acknowledgement||outer.terminal||outer.transport==='failure')return outer;
  if(outer.exit!==undefined&&outer.exit!==0)return outer;
  if(Array.isArray(child)&&child.length>1){
    // An unpaired batch cannot establish which action succeeded.
    return {transport:outer.transport??(outer.exit===0?'success':undefined)};
  }
  const inner=envelope(child,depth+1);
  if(inner.exit===undefined&&!inner.terminal&&!inner.acknowledgement)return outer;
  return {...inner,nested:true,transport:outer.exit===0?'success':outer.transport??inner.transport,
    diagnostic:inner.diagnostic??outer.diagnostic,durationMs:inner.durationMs??outer.durationMs,
    tokens:inner.tokens,usageRef:inner.usageRef};
}

export function historyResult(value:unknown,display=false):Result{
  const result=envelope(value,0,display);
  if(result.exit===undefined||result.exit===0)delete result.diagnostic;
  result.output=typeof value==='string'?value:JSON.stringify(value);
  return result;
}
