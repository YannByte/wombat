import { JSON_SCHEMA, load, YAMLException } from 'js-yaml';
import type { Delivery } from './docker.ts';

function mapping(value:unknown):value is Record<string,unknown> {
  return typeof value==='object' && value!==null && !Array.isArray(value);
}

// Public output paths only. Preserve fields shared by repeated records without
// freezing row counts, values, optional fields or ordering. Do not follow aliases.
function tables(name:string,encoded:string,minimum:number,includeObjects:boolean) {
  const found=new Map<string,Set<string>>();
  const seen=new Set<object>();
  function visit(value:unknown,keys:string[]) {
    if (typeof value!=='object' || value===null || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      const rows:unknown[]=value;
      if (rows.length>=minimum && rows.every(mapping)) {
        const fields=new Set(Object.keys(rows[0]));
        for (const row of rows) for (const field of fields) if (!Object.hasOwn(row,field)) fields.delete(field);
        found.set(JSON.stringify(keys),fields);
      }
    } else if (mapping(value)) {
      // At stable object paths keep named data fields as well as repeated columns.
      // Do not freeze children of arrays or keys that look like generated record IDs.
      if (includeObjects && keys.length<=1) {
        const fields=Object.keys(value).filter(field=>/^[a-zA-Z_][a-zA-Z_-]*$/u.test(field));
        if (fields.length) found.set('object:'+JSON.stringify(keys),new Set(fields));
      }
      for (const [key,child] of Object.entries(value)) visit(child,[...keys,key]);
    }
  }
  try {
    const text=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.from(encoded,'base64'));
    visit(/\.json$/i.test(name) ? JSON.parse(text) : load(text,{schema:JSON_SCHEMA}),[]);
    return found;
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof YAMLException || error instanceof TypeError || error instanceof RangeError) return;
    throw error;
  }
}

export function retainsFields(names:string[],baseline:Delivery,candidate:Delivery,includeObjects=false) {
  return names.every(name=>{
    if (!baseline[name]) return true;
    const before=tables(name,baseline[name],2,includeObjects);
    if (!before?.size) return true;
    const after=candidate[name] && tables(name,candidate[name],1,includeObjects);
    if (!after) return false;
    for (const [key,fields] of before) {
      const current=after.get(key);
      if (!current || [...fields].some(field=>!current.has(field))) return false;
    }
    return true;
  });
}
