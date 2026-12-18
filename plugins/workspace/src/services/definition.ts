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
