import type {EvaluationFiles} from '../storage.js';
import type { EvaluationTrial } from '@wombat/protocol/contracts';
import { digest, materialIndex } from '@wombat/runtime';
import { isUtf8 } from 'node:buffer';
import type { ReviewFiles, SessionDocument } from '@wombat/runtime';
import { trialArtifact, trialDetails } from './task-files.js';

const encode=(text:string)=>Buffer.from(text).toString('base64');

// Never use a delivered filename as a filesystem path, instruction file or executable.
export function reviewEvidence(io:EvaluationFiles, trial:EvaluationTrial, prefix='trial', bundle=false) {
  const details=trialDetails(io, trial);
  const files:ReviewFiles={};
  const events=details?.events ?? trial.trace?.events ?? [];
  const exits=new Map<string,number | undefined>();
  for (const event of events) {
    if (event.kind==='command' && event.phase==='finished') {
      exits.set(event.itemId,exits.has(event.itemId) ? undefined : event.exitCode);
    }
  }
  const commands=(details?.commands ?? []).map(item=>({...item,exitCode:exits.get(item.itemId)}));
  const documents:SessionDocument[]=[...details?.documents ?? []];
  // For a bundle the archived documents already contain the delivery.
  // Engine checksums and path listings are not additional user outputs.
  for (const item of bundle ? [] : trial.artifacts) {
    const bytes=trialArtifact(io, trial,item);
    if (bytes) documents.push({name:item.path,kind:'output',base64:bytes.toString('base64')});
  }
  const trace=prefix+'-trace.json';
  files[trace]=encode(JSON.stringify({
    complete:trial.trace?.complete ?? false,harness:trial.trace?.harness,events,
    timeline:details?.timeline,commands,response:details?.response,
  },null,2));
  const {texts,entries}=packDocuments(files,prefix,documents);
  Object.assign(files,materialIndex(prefix,{trace,documents:entries}));
  return {files,commands,texts,trace:{complete:trial.trace?.complete ?? false,events:events.length,
    index:'evidence/'+prefix+'-index.json'}};
}

// Expose only actual prior deliveries. Bundle adapters archive their own output
// set and use synthetic artifacts for checks. Native trials use stored artifacts.
export function priorOutputs(io:EvaluationFiles, trial:EvaluationTrial,bundle:boolean) {
  const files:ReviewFiles={};
  const outputs:SessionDocument[]=bundle ? trialDetails(io, trial)?.documents?.filter(doc=>doc.kind==='output') ?? [] :
    trial.artifacts.flatMap(item=>{
      const bytes=trialArtifact(io, trial,item);
      return bytes ? [{name:item.path,kind:'output' as const,base64:bytes.toString('base64')}] : [];
    });
  const {texts,entries}=packDocuments(files,'prior',outputs);
  Object.assign(files,materialIndex('prior',{documents:entries}));
  return {files,texts};
}

export function packDocuments(files:ReviewFiles,prefix:string,documents:SessionDocument[]) {
  const texts:{name:string;kind:string;text:string}[]=[];
  const entries=documents.map(({name,kind,base64,view},i)=>{
    const suffix=/\.[a-z0-9]{1,10}$/i.exec(name)?.[0] ?? '.bin';
    const file=prefix+'-'+i+suffix;
    files[file]=base64;
    const bytes=Buffer.from(base64,'base64');
    if (isUtf8(bytes) && !bytes.includes(0)) texts.push({name,kind,text:bytes.toString()});
    const extracted=view ? file+'.txt' : undefined;
    if (view && extracted) {
      files[extracted]=encode(view);
      texts.push({name,kind,text:view});
    }
    return {name,kind,file,extracted,bytes:bytes.length,sha256:digest(bytes)};
  });
  return {texts,entries};
}
