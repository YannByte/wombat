import { scopedPath } from './workspace-inventory.js';
import type {Reference} from './markdown.js';
function localScript(statement:string) {
  return /^(?:(?:bash|sh|node|python3?|pwsh)\s+)?((?:\.\/|[\w.-]+\/)[^ "'\s]+|[\w.-]+\.(?:sh|mjs|js|py|ps1|ts))(?:\s|$)/.exec(statement);
}

export function literalCommand(statement:string) {
  // Only a literal run command in the declared directory binds package.json.
  if (/[\x00-\x1f`$;&|<>*?{}\\]/.test(statement)) return {};
  const script = localScript(statement);
  if (statement.length > 16384) return {script};
  const run = /^(?:corepack +pnpm|npm|pnpm) +run +[a-zA-Z0-9_][\w:.-]{0,99}(?= |$)/.exec(statement);
  if (!run) return {script};
  const argument = / +((?:'[^']*'|"[^"]*"|[^\s'"()[\]~#])+)(?= |$)/y;
  argument.lastIndex = run[0].length;
  while (argument.lastIndex < statement.length) {
    const match = argument.exec(statement);
    if (!match || /^(?:-C|--(?:dir|cwd|prefix)(?:=|$))/.test(match[1].replace(/['"]/g,''))) return {script};
  }
  return {script, pkg:true};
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
