import {packageEntry,manifestCommands,scriptTarget} from '@wombat/workspace';
import path from 'node:path';
import {digest,note} from '@wombat/runtime';
import {lineAt,object,type Source,type WorkspaceFacts} from '@wombat/workspace';
import type {DiagnosisDetail,DiagnosisResult} from '../contracts.js';
import type {ExecutionTrace} from './trace.js';

// Only use the files already examined by this check. No log-derived paths are opened.
// A matching instruction today is an investigation lead, not a historical use anchor.
export function currentFiles(inputs:{
  workflows:Pick<WorkspaceFacts['workflows'],'manifest'|'packageData'|'scripts'|'commands'>;
  instructions:Pick<WorkspaceFacts['instructions'],'instructions'>;
  references:WorkspaceFacts['references'];
},project:string,views:ExecutionTrace[]){
  const {manifest,commands,packageData:pkg}=inputs.workflows;
  const documents=new Set([...inputs.instructions.instructions,...commands.map(c=>c.file),
    ...inputs.references.map(r=>r.file)]);
  const instructions=new Set(inputs.instructions.instructions);
  const calls=new Map(views.flatMap(v=>v.calls.map(c=>[c.step.id,c] as const)));
  const anchors=new Map(views.flatMap(v=>[...v.anchors]));
  const matches=new Map<string,NonNullable<DiagnosisDetail['leads']>>();
  function lookup(action:string,name?:string,reporting=false){
    const key=JSON.stringify([action,name,reporting]);
    const previous=matches.get(key);
    if(previous)return previous;
    const leads:NonNullable<DiagnosisDetail['leads']>=[];
    function add(file:Source,offset:number,basis:string,relation?:typeof leads[number]['relation'],quote?:string){
      if(!file.fingerprint||!file.text||leads.length>=4)return;
      const source=path.relative(project,file.source).split(path.sep).join('/');
      if(!source||source.startsWith('../')||path.isAbsolute(source)||/[\x00-\x1f\x7f]/.test(source))return;
      leads.push({source,line:offset>=0?lineAt(file.text,offset):undefined,version:file.fingerprint,basis,relation,quote:note(quote)&&quote.length<=180?quote:undefined});
    }
    if(reporting)for(const file of instructions){
      // A guard already present is a reason to test its use, never to duplicate it.
      const at=file.text?.search(/(?:^|[。.!?][ \t]*|^[-*][ \t]+)(?:report (?:full and partial|partial and full) results separately|(?:分别|分开)(?:说明|报告).{0,20}(?:整体|全量).{0,20}(?:局部|部分))/im)??-1;
      if(at>=0)add(file,at,'The current instruction separates full and partial results. Check actual use before adding any rule.','coverage');
    }
    if(name&&manifest?.text&&object(pkg)){
      const data=pkg;
      const field=['dependencies','devDependencies','optionalDependencies','peerDependencies'].find(k=>
        object(data[k])&&Object.hasOwn(data[k],name));
      add(manifest,field?manifest.text.indexOf('"'+field+'"'):-1,field?
        'Current root declaration in '+field+'. Verify the install scope.':
        'No direct declaration in the current root manifest. Check the owning workspace before adding a dependency.');
    }
    const entry=packageEntry(action);
    const script=entry?.exact?entry.name:undefined;
    if(script&&manifest?.text&&typeof inputs.workflows.scripts?.[script]==='string'){
      const start=manifest.text.indexOf('"scripts"');
      const offset=start<0?-1:manifest.text.indexOf('"'+script+'"',start);
      add(manifest,offset,'Current scripts.'+script+' entry. Presence alone says nothing about coverage or historical use.','entry');
      const manager=object(pkg)&&typeof pkg.packageManager==='string'&&/^(npm|pnpm|yarn|bun)@/.exec(pkg.packageManager)?.[1];
      if(manager&&script==='test')add(manifest,manifest.text.indexOf('"packageManager"'),manager,'manager');
    }
    if(action.includes(' ')){
      for(const file of documents){
        const i=file.text?.indexOf(action)??-1;
        if(i>=0&&file.text){
          const line=file.text.slice(file.text.lastIndexOf('\n',i)+1).split('\n',1)[0].trim();
          const directive=instructions.has(file)&&/^(?:[-*] )?(?:run |use |执行|运行|使用)\x60?/i.test(line)&&
            line.replace(/^(?:[-*] )?(?:run |use |执行|运行|使用)\s*\x60?/i,'').startsWith(action)&&
            /^(?:[.。]?$| before changing files[.]?$)/i.test(line.slice(line.indexOf(action)+action.length).replace(/^\x60/,''))&&
            !(action==='task start'&&[...instructions].some(s=>s.text?.includes('task show')));
          add(file,i,directive?'Current instruction directs this operation. Verify its scope and actual use.':
            'Current instruction mentions this operation. Historical use is unconfirmed.',directive?'directive':undefined,directive?line:undefined);
        }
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
  // Only a literal script target in the checked root manifest can corroborate
  // a child name missing from the implementation inventory. Never open it.
  const declaredChildren=new Set<string>();
  if(manifest?.state==='present'&&manifest.text&&manifest.fingerprint===digest(manifest.text)&&object(pkg)&&object(pkg.scripts)){
    for(const script of Object.values(pkg.scripts).slice(0,128)){
      if(typeof script!=='string')continue;
      for(const call of manifestCommands(script)??[]){
        const target=call.executable==='node'&&scriptTarget(call);
        if(target&&target.includes('/')&&/\.[cm]?[jt]s$/.test(target))declaredChildren.add(target);
      }
    }
  }
  return {configuration,declaredChildren,attach(details:DiagnosisDetail[]){
    for(const detail of details){
      const call=calls.get(detail.evidence[0]);
      // The boundary of a complete trace is not the command that was omitted.
      // Match a literal root script invocation only. Never execute or open a path from a trace.
      const command=call?.step.command?packageEntry(call.step.command.trim())?.entry:undefined;
      const local=call?.step.directory===project;
      const action=local&&command&&call.step.action==='command'?command:call?.step.action;
      const leads=detail.omission?lookup(detail.omission):action&&call?
        lookup(action,call.diagnostic?.packageName,!!detail.reporting):undefined;
      if(leads?.length)detail.leads=local?leads:leads.filter(l=>!l.relation||l.relation==='coverage');
      // Lifecycle versions cover the script body only. Compare the same root
      // entry using frozen workspace facts, never the entire manifest digest.
      if(!call||detail.omission||call.step.directory!==project||call.step.result!=='failure')continue;
      const anchor=anchors.get(call.step.id);
      const key=anchor?.location.match(/^scripts\.([a-z0-9:_-]{1,100})$/)?.[1];
      const script=key&&inputs.workflows.scripts?.[key];
      if(anchor?.role==='used'&&key&&typeof script==='string'&&anchor.version===digest(script)&&
        (call.step.command==='npm run '+key||key==='test'&&call.step.command==='npm test')&&
        leads?.some(l=>l.source==='package.json'&&l.relation==='entry')){
        const suiteNotStarted=anchor.effect==='suite_not_started'&&key==='test';
        detail.matchedScript={step:call.step.id,suiteNotStarted};
        // Quote only the confirmed placeholder value, never the surrounding
        // manifest (which may be minified or include unrelated settings).
        if(suiteNotStarted&&manifest?.text){
          const literal=JSON.stringify(script);
          const start=manifest.text.indexOf('"scripts"');
          const at=start<0?-1:manifest.text.indexOf(literal,start);
          if(at>=0&&literal.length<=180&&manifest.text.indexOf(literal,at+1)<0){
            const line=lineAt(manifest.text,at);
            detail.leads=leads.map(l=>l.source==='package.json'&&l.relation==='entry'?{...l,line,quote:literal}:l);
          }
        }
      }
    }
  }};
}
