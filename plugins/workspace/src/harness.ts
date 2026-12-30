import { createHash } from 'node:crypto';
import { CoreError } from './contracts.js';

export type Tree = readonly {root:'workspace'|'user'|'managed'|'builtin'|'extension'|'runtime';path:string;sha256:string;executable:boolean}[];
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const invalid=(message:string)=>new CoreError('INVALID_ARGUMENT',message);
const order=(a:string,b:string)=>a<b?-1:a>b?1:0;

function filePath(value:string) {
  if (!value || value!==value.normalize('NFC') || /[\\:\x00-\x1f\x7f]/.test(value) ||
      value.split('/').some(part=>!part || part==='.' || part==='..')) throw invalid('Invalid asset path.');
  return value;
}

export function treeFingerprint(tree:Tree) {
  const entries=new Map<string,[string,string,boolean]>();
  for (const file of tree) {
    const name=file.root+':'+filePath(file.path);
    const key=name.toLowerCase();
    if (entries.has(key) || !/^[a-f0-9]{64}$/.test(file.sha256)) throw invalid('Ambiguous or invalid tree entry.');
    entries.set(key,[name,file.sha256,file.executable]);
  }
  return hash([...entries.values()].sort(([a],[b])=>order(a,b)));
}
