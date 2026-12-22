import {contracts, owners} from './operation-schemas.ts';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {compile} from 'json-schema-to-typescript';
import Ajv from 'ajv';
import standalone from 'ajv/dist/standalone/index.js';
import ucs2lengthModule from 'ajv/dist/runtime/ucs2length.js';

// Inline Ajv's Unicode helper so generated ESM needs no CommonJS loader.
const ucs2length = ucs2lengthModule.default ?? ucs2lengthModule;
ucs2length.code = ucs2length.toString();
const emit = standalone.default ?? standalone;
const checking = process.argv.includes('--check');
const host = 'packages/wombat';
const cli = 'plugins/interfaces/cli';
const definitions = contracts.result.definitions;
const create = () => new Ajv({code:{source:true,esm:true},strict:true,inlineRefs:false});

async function output(file, content) {
  if (checking) {
    if (await readFile(file,'utf8') !== content) throw new Error('Contract drift: '+file);
  } else {
    await mkdir(file.slice(0,file.lastIndexOf('/')),{recursive:true});
    await writeFile(file,content);
  }
}

function types(schema, name) {
  return compile(schema,name,{
    bannerComment:'/* Generated from TypeScript contracts. Run pnpm contracts:generate. */',
    additionalProperties:false,ignoreMinAndMaxItems:true,
  });
}

async function validator(dir, name, schema, rootType) {
  const ajv=create();
  const base=dir+'/src/generated/validate-'+name;
  await output(base+'.js',emit(ajv,ajv.compile(schema)));
  await output(base+'.d.ts',`import type { ${rootType} } from './${name}.js';
export function validate(value: unknown): value is ${rootType};
export namespace validate { let errors: readonly {instancePath:string;schemaPath:string;keyword:string;params:Record<string,unknown>;message?:string}[] | null; }
`);
}

for (const [name,schema] of Object.entries(contracts)) {
  const internal=name==='command'||name==='result';
  const rootType=name==='cli-help'?'Help':name==='command'?'Command':'Response';
  if (!internal) {
    const version=schema.properties.outputVersion;
    await output(`docs/schemas/${name}-v${version?.const??version?.minimum??1}.schema.json`,JSON.stringify(schema,null,2)+'\n');
  }
  const model=await types(schema,rootType);
  await output(cli+'/src/generated/'+name+'.ts',model);
  if (internal) await output(host+'/src/generated/'+name+'.ts',model);
  await validator(internal?host:cli,name,schema,rootType);
}

// Project referenced shapes at generation time. A stored reference never
// creates a runtime dependency on the plugin that produced the evidence.
async function project(dir,names,actions) {
  const oneOf=[...new Set(names)].map(name=>({$ref:'#/definitions/'+name}));
  const base=dir+'/src/generated/';
  await output(base+'result.ts',await types({oneOf,definitions},'Model'));
  if(actions) await output(base+'command.ts',await types({oneOf:actions},'Command'));
}

await project('packages/runtime',Object.keys(owners.runtime.definitions));
for (const [name,owner] of Object.entries(owners)) {
  if (name==='host'||name==='runtime') continue;
  const dir='plugins/'+name;
  const imports=owner.references;
  const actions=[...owner.actions,...contracts.command.oneOf.filter(action=>imports.actions.includes(action.properties.action.const))];
  await project(dir,[...Object.keys(owner.definitions),...imports.results],actions);
  if(owner.generateCommandValidator) await validator(dir,'command',{oneOf:actions},'Command');
  const ajv=create();
  const records={...definitions};
  const exports={};
  const declarations=["import type * as Model from './result.js';","import type {Command} from './command.js';"];
  for(const record of owner.records) {
    const key=typeof record==='string'?record:record.name;
    let type='Model.'+key;
    if(typeof record!=='string') {
      const {action}=record;
      const matches=actions.filter(item=>item.properties.action.const===action);
      if(!matches.length || Object.hasOwn(records,key)) throw new Error('Invalid record projection: '+key);
      records[key]={oneOf:matches};
      type="Extract<Command,{action:'"+action+"'}>";
    }
    exports['is'+key]='records#/definitions/'+key;
    declarations.push('export function is'+key+'(value: unknown): value is '+type+';');
  }
  ajv.addSchema({definitions:records},'records');
  await output(dir+'/src/generated/validate-records.js',emit(ajv,exports));
  await output(dir+'/src/generated/validate-records.d.ts',declarations.join('\n')+'\n');
}
