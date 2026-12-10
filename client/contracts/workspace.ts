// Shared schemas build the public discriminated request and result unions.
const text = { type: 'string' };
const integer = { type: 'integer', minimum: 1, maximum: 1000000 };
const bool = { type: 'boolean' };
const optional = (schema: object) => ({ schema });
const list = (items: object, maxItems = 64) => ({ type: 'array', items, maxItems });
const enumOf = (...values: string[]) => ({ type: 'string', enum: values });
const property = (value: string) => ({ type: 'string', const: value });
const ref = (name: string) => ({ $ref: '#/definitions/' + name });
const shape = (fields: Record<string, object>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.entries(fields).filter(([, value]) => !('schema' in value)).map(([name]) => name),
  properties: Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, 'schema' in value ? value.schema : value])),
});
const host = enumOf('codex', 'claude-code');
const versions = shape({ codex: optional(text), 'claude-code': optional(text) });
const scope = {
  project: text, cwd: optional(text), configurationHosts: optional(list(host, 2)), hostVersions: optional(versions),
  requiredInstructions: optional(list(text, 16)), generatedTargets: optional(list(text, 32)),
  sourceSkillRoots: optional(list(text, 16)),
  rules: optional(list(text, 10)), evidenceFile: optional(text),
  task: optional(shape({ hook: optional(text), requiredOperation: optional(text), permissionLimit: optional(text) })),
};
export const workspaceActions = [
  shape({ action: property('check'), ...scope }),
  shape({ action: property('recheck'), checkId: text, findingId: optional(text) }),
  shape({ action: property('change_review'), changeId: text }),
  shape({ action: property('change_apply'), changeId: text, revision: text }),
  shape({ action: property('change_undo'), receiptId: text }),
];

export const workspaceResultDefinitions = {
  Evidence: shape({
    source: text, basis: enumOf('static', 'host_observation', 'execution'), fingerprint: optional(text),
    detail: text, line: optional(integer), column: optional(integer),
  }),
  Finding: shape({
    id: text, subject: text, rule: text, revision: text, host, hostVersion: optional(text), cwd: text,
    status: enumOf('pass', 'issue', 'unconfirmed', 'not_applicable'), effect: enumOf('defect', 'advice', 'policy'),
    severity: enumOf('info', 'warning', 'error'), maturity: enumOf('static', 'documented', 'observed'),
    scope: enumOf('workspace', 'task'), message: text, evidence: list(ref('Evidence'), 12),
    changeId: optional(text), approval: optional(bool), causedBy: optional(text),
    correspondence: optional(enumOf('matched', 'removed', 'new', 'unmatched', 'revision_changed', 'scope_changed')),
  }),
  CheckResult: shape({
    outputVersion: { type: 'integer', const: 2 }, kind: property('check'), checkId: text,
    project: text, cwd: text, configurationHosts: list(host, 2), hostVersions: versions,
    capabilities: list(shape({ host, discovery: bool, loadObservation: bool, isolatedExecution: bool }), 2),
    coverage: optional(shape({
      skillRoots: list(shape({ host, path: text, origin: enumOf('host', 'source'),
        status: enumOf('scanned', 'absent', 'partial', 'unconfirmed') }), 600),
      readFiles: list(text, 300), documents: list(text, 192),
      excluded: list(shape({ path: text, reason: text }), 300), limits: list(text, 16),
    })),
    findings: list(ref('Finding'), 180), truncated: bool, previousCheckId: optional(text),
  }),
  ChangeResult: shape({
    outputVersion: { type: 'integer', const: 2 }, kind: property('change'), changeId: text,
    revision: text, project: text, path: text, origin: enumOf('check', 'trial', 'skill'),
    beforeHash: text, afterHash: text, diff: text,
    status: enumOf('proposed', 'applied', 'undone'), receiptId: optional(text),
  }),
};
