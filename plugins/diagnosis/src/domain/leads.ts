import path from 'node:path';
import {lineAt,object,type Source,type WorkspaceFacts} from '@wombat/workspace';
import type {DiagnosisDetail,DiagnosisResult} from '../contracts.js';
import type {ExecutionTrace} from './trace.js';

// Only use the files already examined by this check. No log-derived paths are opened.
// A matching instruction today is an investigation lead, not a historical use anchor.
export function currentFiles(inputs:WorkspaceFacts,project:string,views:ExecutionTrace[]){
  const {manifest,commands}=inputs.workflows;
  const documents=new Set([...inputs.instructions.instructions,...commands.map(c=>c.file),
    ...inputs.references.map(r=>r.file)]);
  const calls=new Map(views.flatMap(v=>v.calls.map(c=>[c.step.id,c] as const)));
  let pkg:unknown;
  if(manifest?.text)try{pkg=JSON.parse(manifest.text);}catch{ /* Malformed configuration supplies no declaration evidence. */ }
  const matches=new Map<string,NonNullable<DiagnosisDetail['leads']>>();
  function lookup(action:string,name?:string){
    const key=JSON.stringify([action,name]);
    const previous=matches.get(key);
    if(previous)return previous;
    const leads:NonNullable<DiagnosisDetail['leads']>=[];
    function add(file:Source,offset:number,basis:string){
      if(!file.fingerprint||!file.text||leads.length>=4)return;
      const source=path.relative(project,file.source).split(path.sep).join('/');
      if(!source||source.startsWith('../')||path.isAbsolute(source)||/[\x00-\x1f\x7f]/.test(source))return;
      leads.push({source,line:offset>=0?lineAt(file.text,offset):undefined,version:file.fingerprint,basis});
    }
    if(name&&manifest?.text&&object(pkg)){
      const data=pkg;
      const field=['dependencies','devDependencies','optionalDependencies','peerDependencies'].find(k=>
        object(data[k])&&Object.hasOwn(data[k],name));
      add(manifest,field?manifest.text.indexOf('"'+field+'"'):-1,field?
        'Current root declaration in '+field+'. Verify the install scope.':
        'No direct declaration in the current root manifest. Check the owning workspace before adding a dependency.');
    }
    const script=/^npm (?:run )?(test|build|check|verify|lint)$/.exec(action)?.[1];
    if(script&&manifest?.text&&typeof inputs.workflows.scripts?.[script]==='string'){
      const start=manifest.text.indexOf('"scripts"');
      const offset=start<0?-1:manifest.text.indexOf('"'+script+'"',start);
      add(manifest,offset,'Current scripts.'+script+' entry. Check which suites it includes before changing dependencies.');
    }
    if(!action.startsWith('command/')&&action.includes(' ')){
      for(const file of documents){
        const i=file.text?.indexOf(action)??-1;
        if(i>=0)add(file,i,'Current instruction mentions this operation. Historical use is unconfirmed.');
        if(leads.length>=4)break;
      }
    }
    matches.set(key,leads);
    return leads;
  }
  // Preserve only known action labels and matching file references. A successful
  // step can need configuration evidence before any local finding exists.
  const actions=new Set([...calls.values()].map(c=>c.step.action).filter(a=>a.includes(' ')));
  const configuration:NonNullable<DiagnosisResult['currentConfiguration']>=[];
  for(const action of actions){
    const leads=lookup(action);
    if(leads.length)configuration.push({action,leads});
  }
  return {configuration,attach(details:DiagnosisDetail[]){
    for(const detail of details){
      const call=calls.get(detail.evidence[0]);
      if(!call)continue;
      const leads=lookup(call.step.action,call.diagnostic?.packageName);
      if(leads.length)detail.leads=leads;
    }
  }};
}
