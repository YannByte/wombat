import type { RecordStore } from '@wombat/runtime';
import type { DiagnosisStorage } from '../storage.js';
import type { DiagnosisResult } from '../contracts.js';

// Keep the home read independent of the size of the archived traces.
export function indexDiagnosis(db: RecordStore, run: DiagnosisResult) {
  const current = db.read('diagnosis-index', 'latest');
  db.save('diagnosis-index', 'latest', { id: run.diagnosisId, total: run.total }, current?.version ?? 0);
}
export function latestDiagnosis(storage: DiagnosisStorage, project: string) {
  const ws = storage.files.locate(storage.files.workspaceRecordId(project));
  if (!ws || ws.project !== project) return;
  return storage(ws, (db) => {
    const row = db.read('diagnosis-index', 'latest')?.value;
    if (
      row &&
      typeof row === 'object' &&
      'id' in row &&
      typeof row.id === 'string' &&
      'total' in row &&
      typeof row.total === 'number' &&
      Number.isSafeInteger(row.total) &&
      row.total >= 0
    )
      return { id: row.id, total: row.total };
  });
}
