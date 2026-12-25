import {packageEntry} from './shell.js';
import path from 'node:path';
import { evidence,lineAt,object,scopedPath,type Files,type Source,type Scope,type NativeFact } from './workspace-inventory.js';
import type {Reference} from './markdown.js';
import {makeTarget} from './make.js';

export type CommandFact=NativeFact & {
  makeTarget?:string;
  target?:{source:Source;name:string;offset:number} & ({kind:'package';scripts:string[]}|{kind:'script';alternatives?:Source[]});
};

// The inventory supplies only locally equivalent names. The RuleGroup decides
// whether the evidence is sufficient for a replacement.
export function equivalentName(name:string,other:string) {
  const clean=(s:string)=>s.toLowerCase().replace(/[-_:.]/g,'').replace(/ation$/,'');
  return name!==other && clean(name)===clean(other);
}

export function scriptAlternatives(files:Files,target:string) {
  const {dir,name,ext}=path.parse(target);
  const inventory=files.list(dir);
  if (!inventory?.complete) return;
  const matches=inventory.files.filter(entry=>{
    const other=path.parse(entry);
    return other.ext===ext && equivalentName(name,other.name);
  });
  return matches.length===1?[files.file(path.join(dir,matches[0]))]:[];
}

export function localScript(statement:string) {
  return /^(?:(?:bash|sh|node|python3?|pwsh)\s+)?((?:\.\/|[\w.-]+\/)[^ "'\s]+|[\w.-]+\.(?:sh|mjs|js|py|ps1|ts))(?:\s|$)/.exec(statement);
}

export function literalCommand(statement:string) {
  const entry=packageEntry(statement);
  const pkg = entry && /^((?:corepack\s+pnpm|npm|pnpm)\s+run\s+)([a-zA-Z0-9_.:-]+)(?:\s|$)/.exec(statement);
  const script = localScript(statement);
  return {pkg:pkg&&pkg[2]===entry?.name?pkg:null,script};
}

export function commandDirectory(project:string,cwd:string,ref:Reference) {
  if (!ref.knownCwd) return;
  if (!ref.relative) return cwd;
  let base = ref.fromProject ? project : cwd;
  if (ref.relative.startsWith('/')) return;
  for (const part of ref.relative.split('/')) {
    if (!part) continue;
    const next = scopedPath(project,base,part);
    if (!next) return;
    base = next;
  }
  return base;
}

export function commandFact(files: Files, scope: Scope, file: Source, reference: Reference, options: {
  hook?: boolean; generated: ReadonlySet<string>; cwd?: string;
}): CommandFact {
  const subject = {
    identity: file.source + '#' + reference.locator,
    evidence: [evidence(file, lineAt(file.text ?? '', reference.offset))],
  };
  const unknown = (detail: string): CommandFact => ({ ...subject, state: 'unknown', detail });
  const statement = reference.command;
  const base = commandDirectory(scope.project,options.cwd ?? scope.cwd,reference);
  if (!base) return unknown('The command working directory is unconfirmed.');
  if (/[\x00-\x1f`$;&|<>*?{}\\]/.test(statement)) return unknown('The command depends on dynamic shell syntax or arguments.');
  const ambiguous = !options.hook && !reference.relative && base !== scope.project;
  if (/^(?:g?make)(?:\s|$)/.test(statement)) return makeTarget(files, subject, base, statement, options.generated,
    ambiguous);
  const {pkg,script}=literalCommand(statement);
  if (!pkg && !script) return unknown('The command has no supported literal local target.');
  if (pkg) {
    const name = pkg[2]!;
    const source = files.file(path.join(base, 'package.json'));
    subject.evidence.push(evidence(source));
    if (source.state !== 'present') return unknown('The package directory or its script inventory is unconfirmed.');
    const data = files.json(source);
    if (!object(data) || (!object(data.scripts) && data.scripts !== undefined)) return unknown('The package script inventory could not be parsed.');
    const scripts = object(data.scripts) ? data.scripts : {};
    if (Object.hasOwn(scripts, name) && typeof scripts[name] === 'string') return { ...subject, state: 'present', detail: 'Package script is declared.' };
    if (ambiguous) return unknown('The package script is absent in the selected working directory. The command working directory is unconfirmed.');
    if (options.generated.has(name)) return unknown('The package entry is expected to be generated.');
    return {...subject,state:'missing',detail:`Package script "${name}" is absent.`,
      target:{kind:'package',source,name,offset:reference.offset+pkg[1]!.length,scripts:Object.keys(scripts).filter(key=>typeof scripts[key]==='string')}};
  }
  const entry = script![1]!;
  const target = scopedPath(scope.project, base, entry);
  if (!target) return unknown('The script is outside the readable project scope.');
  if (options.generated.has(path.relative(scope.project, target).split(path.sep).join('/'))) return unknown('The target is expected to be generated.');
  const observed = files.file(target);
  if (observed.state === 'missing' && ambiguous) {
    return { ...subject, state: 'unknown', evidence: [...subject.evidence, evidence(observed)],
      detail: 'The script is absent relative to the selected working directory. The command working directory is unconfirmed.' };
  }
  return { ...subject, state: observed.state, evidence: [...subject.evidence, evidence(observed)],
    detail: observed.state === 'present' ? 'The local script target exists.' :
      observed.state === 'missing' ? `Local script "${entry}" is absent.` : 'The local script target is unconfirmed.',
    target:{kind:'script',source:observed,name:entry,
      alternatives:observed.state==='missing'?scriptAlternatives(files,target):undefined,offset:reference.offset+statement.indexOf(entry)},
  };
}
