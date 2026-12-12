// Shared schemas build the public discriminated request and result unions.
const text = { type: 'string' };
const integer = { type: 'integer', minimum: 1, maximum: 1000000 };
const bool = { type: 'boolean' };
const optional = (schema: object) => ({ schema });
const list = (items: object, maxItems = 64) => ({ type: 'array', items, maxItems });
const digest = { type: 'string', pattern: '^[a-f0-9]{64}$' };
const nullableDigest = { anyOf: [digest, { type: 'null' }] };
const content = { type: 'string', maxLength: 131072 };
const note = { type: 'string', minLength: 1, maxLength: 512 };
const activationVersion = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
const enumOf = (...values: string[]) => ({ type: 'string', enum: values });
const property = (value: string) => ({ type: 'string', const: value });
const ref = (name: string) => ({ $ref: '#/definitions/' + name });
const shape = (fields: Record<string, object>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.entries(fields).filter(([, value]) => !('schema' in value)).map(([name]) => name),
  properties: Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, 'schema' in value ? value.schema : value])),
});
const host = enumOf('codex', 'claude-code', 'dsh');
const status = enumOf('pass', 'issue', 'unconfirmed', 'not_applicable');
const count = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
const versions = shape({ codex: optional(text), 'claude-code': optional(text), dsh: optional(text) });
const scope = {
  project: text, cwd: optional(text), configurationHosts: optional(list(host, 3)), hostVersions: optional(versions),
  requiredInstructions: optional(list(text, 16)), generatedTargets: optional(list(text, 32)),
  sourceSkillRoots: optional(list(text, 16)),
  rules: optional(list(text, 10)), evidenceFile: optional(text),
  task: optional(shape({ hook: optional(text), requiredOperation: optional(text), permissionLimit: optional(text) })),
};
export const workspaceActions = [
  shape({ action: property('check'), ...scope }),
  shape({ action: property('recheck'), checkId: text, findingId: optional(text) }),
  shape({ action: property('check_findings'), checkId: text, findingId: optional(text),
    path: optional(text), rule: optional(text), status: optional(status) }),
  shape({ action: property('propose'), project: text, path: text, expectedSha256: nullableDigest, content, goal: note }),
  shape({ action: property('propose'), changeId: text, activationVersion, content }),
  shape({ action: property('change_review'), changeId: text, revision: optional(digest) }),
  shape({ action: property('change_reselect'), changeId: text, revision: digest, activationVersion, reason: note, requestId: note }),
  shape({ action: property('change_apply'), changeId: text, revision: digest, activationVersion }),
  shape({ action: property('change_undo'), receiptId: text }),
];

export const workspaceResultDefinitions = {
  Evidence: shape({
    source: text, basis: enumOf('static', 'host_observation', 'execution'), fingerprint: optional(text),
    detail: text, line: optional(integer), column: optional(integer),
  }),
  Finding: shape({
    id: text, subject: text, rule: text, revision: text, host, hostVersion: optional(text), cwd: text,
    status, effect: enumOf('defect', 'advice', 'policy'),
    severity: enumOf('info', 'warning', 'error'), maturity: enumOf('static', 'documented', 'observed'),
    scope: enumOf('workspace', 'task'), message: text, evidence: list(ref('Evidence'), 12),
    changeId: optional(text), approval: optional(bool), causedBy: optional(text), evidenceOmitted: optional(count),
    previousStatus: optional(status),
    correspondence: optional(enumOf('matched', 'removed', 'new', 'unmatched', 'revision_changed', 'scope_changed')),
  }),
  CheckResult: shape({
    outputVersion: { type: 'integer', const: 2 }, kind: property('check'), checkId: text,
    project: text, cwd: text, configurationHosts: list(host, 3), hostVersions: versions,
    capabilities: list(shape({ host, discovery: bool, loadObservation: bool, isolatedExecution: bool }), 3),
    coverage: optional(shape({
      skillRoots: { type: 'array', items: shape({ host, path: text, origin: enumOf('host', 'source'),
        status: enumOf('scanned', 'absent', 'partial', 'unconfirmed') }) },
      readFiles: { type: 'array', items: text }, documents: { type: 'array', items: text },
      excluded: { type: 'array', items: shape({ path: text, reason: text }) }, limits: list(text, 16),
    })),
    findings: { type: 'array', items: ref('Finding') }, truncated: bool, previousCheckId: optional(text),
    changes: optional(shape({ new: count, resolved: count, removed: count, open: count, unmatched: count })),
    summary: optional(shape({
      reportPath: text,
      totals: shape({ pass: count, issue: count, unconfirmed: count, not_applicable: count }),
      matched: count, returned: count,
      coverage: shape({ skillRoots: count, readFiles: count, documents: count, excluded: count }),
    })),
  }),
  ChangeResult: shape({
    outputVersion: { type: 'integer', const: 3 }, kind: property('change'), changeId: text,
    revision: digest, activeRevision: digest, activationVersion, project: text, path: text,
    origin: enumOf('check', 'skill'), goal: note,
    beforeHash: nullableDigest, afterHash: digest, diff: text,
    checkEvidence: optional(shape({ checkId: text, findingId: text })),
    status: enumOf('proposed', 'applied', 'undone'), receiptId: optional(text),
  }),
};
