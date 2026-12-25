import { structuredPatch, formatPatch, FILE_HEADERS_ONLY } from 'diff';
import { CoreError } from '@wombat/runtime/contracts';
import path from 'node:path';

export type Edit = { file: string; start: number; next: number; before: string[]; after: string[] };
type Content = { before: string | null; after: string };

// A zero-context hunk never counts unchanged lines as replacements. Bound
// worst-case unrelated files rather than attributing an approximate edit.
export function revisionEdits(file: string, { before, after }: Content) {
  const patch = structuredPatch(
    before === null ? '/dev/null' : 'a/' + file,
    'b/' + file,
    before ?? '',
    after,
    undefined,
    undefined,
    { context: 0, maxEditLength: 8192, timeout: 1500 },
  );
  if (!patch) throw new CoreError('RESOURCE_LIMIT', 'Split the revision into smaller edits.');
  const edits: Edit[] = patch.hunks.map((h) => ({
    file,
    start: h.oldStart,
    next: h.newStart,
    before: h.lines.filter((l) => l.startsWith('-')).map((l) => l.slice(1)),
    after: h.lines.filter((l) => l.startsWith('+')).map((l) => l.slice(1)),
  }));
  return { edits, diff: formatPatch(patch, FILE_HEADERS_ONLY) };
}

export function fileEdits(target: string, project: string, content: Content) {
  return revisionEdits(path.relative(project, target).split(path.sep).join('/'), content);
}
export function changedLines(before: string | null, after: string) {
  const { edits } = revisionEdits('', { before, after });
  return {
    line: edits[0]?.start ?? 1,
    removed: edits.reduce((n, h) => n + h.before.length, 0),
    added: edits.reduce((n, h) => n + h.after.length, 0),
  };
}
