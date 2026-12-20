import { CoreError } from '@wombat/protocol/contracts';
const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

export function isSafeFile(name: string, directories:readonly string[]=[], entries?:ReadonlySet<string>): boolean {
  const parts = name.split('/');
  return name.length <= 256 && !parts.some((piece, i) => !piece || piece === '.' || piece === '..' ||
      /[\x00-\x1f\x7f\\:*?"<>|]/.test(piece) || /[ .]$/.test(piece) || reserved.test(piece) || piece === 'node_modules' ||
      (piece.startsWith('.') && !(i===0 && (entries?.has(name) || directories.includes(piece+'/'+parts[i+1])))));
}

export function safeFile(name: string, directories:readonly string[]=[]): string {
  if (!isSafeFile(name,directories)) {
    throw new CoreError('INVALID_ARGUMENT','Use bounded workspace-relative paths without agent settings, hidden files or traversal.');
  }
  return name;
}

// Only for an already validated asset in a sealed snapshot or isolated sandbox.
export function snapshotPath(name:string) {
  const [root]=name.split('/');
  return safeFile(name,[root+'/skills']);
}
