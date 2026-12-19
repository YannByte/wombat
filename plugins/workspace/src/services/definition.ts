import path from 'node:path';
import type {Inventory} from '@wombat/runtime';
import {safeFile} from '../domain/material-path.js';
import {JSON_SCHEMA,load} from 'js-yaml';
import {CoreError} from '@wombat/protocol/contracts';

// A definition has one level of scalar fields and lists of strings. Never
// deserialize a request envelope, aliases, custom tags or executable objects.
export function definition(text:string,fields:readonly string[]) {
  const invalid=(field:string)=>new CoreError('INVALID_DEFINITION','Invalid definition.',{field});
  let value:unknown;
  try {value=load(text,{schema:JSON_SCHEMA});} catch {throw invalid('file');}
  if (!value||typeof value!=='object'||Array.isArray(value)) throw invalid('file');
  const result=new Map<string,string[]>();
  for (const [key,raw] of Object.entries(value)) {
    if (!fields.includes(key)) throw invalid(/^[a-zA-Z-]{1,40}$/.test(key)?key:'file');
    const items=Array.isArray(raw)?raw:[raw];
    if (!items.length||items.length>32||!items.every(item=>typeof item==='string'&&item.trim())) throw invalid(key);
    result.set('--'+(key==='inputs'?'input':key),items);
  }
  return result;
}

export function readMaterial(io:Inventory,project:string,directories:readonly string[],name:string,optional=false) {
  const invalid=()=>new CoreError('INVALID_DEFINITION','Invalid workspace material.',{field:'path'});
  try {
    const file=path.join(project,safeFile(name,directories));
    if (optional&&!io.stat(file,{throwIfNoEntry:false})) return null;
    if (io.canonical(file)!==file) throw invalid();
    return io.readRegular(file,1024*1024).text;
  } catch {throw invalid();}
}
