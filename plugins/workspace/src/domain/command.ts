import {packageEntry} from './shell.js';
import { scopedPath } from './workspace-inventory.js';
import type {Reference} from './markdown.js';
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
