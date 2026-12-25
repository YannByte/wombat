import { fileURLToPath } from 'node:url';

// In source runs Tree-sitter loads the pinned assets. The CLI bundles their bytes.
export const runtime: string | Uint8Array = fileURLToPath(
  import.meta.resolve('web-tree-sitter/tree-sitter.wasm'),
);
export const grammar: string | Uint8Array = fileURLToPath(
  import.meta.resolve('tree-sitter-bash/tree-sitter-bash.wasm'),
);
