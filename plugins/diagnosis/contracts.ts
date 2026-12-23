import {
  agent, bool, count, digest, enumOf, integer, list, note, optional, property, ref, shape,
  text,
} from '../../scripts/schema-fields.ts';
import {
  parent,
} from '../workspace/contract-fields.ts';

const status = enumOf('passed', 'issue', 'unconfirmed', 'not_applicable');
const versions = shape({ codex: optional(text), 'claude-code': optional(text), dsh: optional(text), antigravity: optional(text) });
const scope = {
  project: text, cwd: optional(text), configurationAgents: optional(list(agent, 8)), agentVersions: optional(versions),
  requiredInstructions: optional(list(text, 16)), generatedTargets: optional(list(text, 32)),
  sourceSkillRoots: optional(list(text, 16)),
  rules: optional(list(text, 10)), evidenceFile: optional(text),
  task: optional(shape({ hook: optional(text), requiredOperation: optional(text), permissionLimit: optional(text) })),
};

export const actions = [
  shape({action:property('diagnose'),...scope,candidate:optional(parent),history:optional(note),
    sourceRefs:optional({...list(note,64),minItems:1}),model:optional(note),maxSessions:optional(integer),
    mode:optional(enumOf('selective','full')),maxTurns:optional({...integer,maximum:20}),timeoutMs:optional(integer),
    maxTokens:optional({...integer,maximum:100000000}),taskTokens:optional({...integer,maximum:100000000})}),
  shape({action:property('diagnosis_issues'),project:text,diagnosisId:note,cursor:optional(note)}),
  shape({action:property('diagnosis_show'),project:text,diagnosisId:note,issueId:note,cursor:optional(note)}),
  shape({action:property('diagnosis_draft'),project:text,diagnosisId:note,issueId:note}),
  shape({action:property('diagnosis_recheck'),project:text,diagnosisId:note,issueId:optional(note)}),
  shape({ action: property('check'), ...scope, candidate:optional(parent) }),
  shape({ action: property('recheck'), project:text, checkId: text, findingId: optional(text) }),
  shape({ action: property('check_findings'), project:text, checkId: text, findingId: optional(text),
    path: optional(text), rule: optional(text), status: optional(status) }),
];

const leads=list(shape({source:text,line:optional(integer),version:digest,basis:note}),4);

export const definitions = {
  StaticObservation:shape({
    state:enumOf('present','missing','unknown','invalid','irrelevant','blocked','shadowed'),
    target:optional(enumOf('package','script','make','reference','variable')),name:optional(note),
    provider:optional(note),host:optional(note),approval:optional(bool),
    constraint:optional(enumOf('outside','truncated','omitted','generated','conditional')),
  }),
  Finding: shape({
    id: text, subject: text, rule: text, revision: text, agent:ref('AgentId'), agentVersion: optional(text), cwd: text,
    status, effect: enumOf('defect', 'advice', 'policy'),
    severity: enumOf('info', 'warning', 'error'), maturity: enumOf('static', 'documented', 'observed'),
    scope: enumOf('workspace', 'task'), fact:optional(ref('StaticObservation')), message: text, evidence: list(ref('Evidence'), 12),
    repairable: optional(bool), approval: optional(bool), causedBy: optional(text), evidenceOmitted: optional(count),
    previousStatus: optional(status),
    correspondence: optional(enumOf('matched', 'removed', 'new', 'unmatched', 'revision_changed', 'scope_changed')),
  }),
  DiagnosisResult: shape({
    kind:property('diagnosis'),diagnosisId:note,checkId:note,check:optional(ref('CheckResult')),
    scope:list(shape({agent,window:bool})),
    taxonomy:note,program:note,partial:bool,gaps:list(note,256),total:count,returned:count,truncated:bool,
    cursor:optional(note),additionalCritical:count,affectedTasks:count,
    currentConfiguration:optional(list(shape({action:note,leads}),64)),
    coverage:list(shape({layer:note,staticRules:list(note),historySteps:count,attributed:count}),7),
    history:shape({status:enumOf('not_requested','unavailable','empty','partial','observed'),agent:optional(agent),
      from:optional(note),until:optional(note),zone:optional(note),completed:count,excerpts:count,trials:optional(count),
      tasks:list(shape({execution:digest,source:digest,version:digest,ended:optional(note),outcome:note,steps:count,unconfirmedFailures:count,
        calls:optional(count),knownResults:optional(count),turnTokens:optional(count),eligible:optional(bool),attributed:optional(count),trial:optional(bool),task:optional(digest),gaps:list(note)}),2048),
      outcomes:list(shape({outcome:note,tasks:count})),excluded:list(shape({reason:note,count}))}),
    analysis:shape({model:optional(note),sessions:count,status:enumOf('not_requested','partial','completed'),
      attempts:list(ref('RoleAttempt'),100),uncovered:list(note,2048),skipped:optional(list(digest,2048)),
      reviewed:optional(list(digest,2048)),parentDiagnosisId:optional(note),
      mode:optional(enumOf('selective','full')),screened:optional(list(digest,2048)),selected:optional(list(digest,2048)),
      stop:optional(note),budget:optional(shape({sessions:count,maxTurns:count,timeoutMs:count,maxTokens:optional(count),taskTokens:optional(count)})),
      investigations:optional(list(shape({execution:digest,turns:count,bytes:count,reads:list(digest,20),stop:optional(note)}),100))}),
    issues:list(ref('DiagnosisIssue'),100000),details:optional(list(ref('DiagnosisDetail'),2048)),
    draft:optional(shape({prompt:optional(note),representative:note,materials:list(note),criteria:list(note),
      counterexamples:list(note,2048),missing:list(note),verified:bool})),
  }),
  DiagnosisIssue:shape({id:note,title:text,fact:optional(ref('StaticObservation')),verificationAction:optional(note),
    location:optional(shape({source:text,line:optional(integer)})),recovered:count,unresolved:count,severity:enumOf('unknown','low','medium','high'),basis:note,
    findingId:optional(note),rule:optional(note),repairable:optional(bool),diagnoses:list(note,2048),
    flaws:list(shape({id:note,mechanism:note,diagnoses:list(note,2048),layers:list(note),tasks:count,evidence:list(note,2048)}),2048),
    affected:count,retries:count,comparable:optional(count),inconclusive:count,counterexamples:list(note,2048),
    gaps:list(note),next:list(enumOf('diagnosis_show','diagnosis_draft','improvement_start')),durationMs:optional(count),tokens:optional(count)}),
  DiagnosisDetail:shape({id:note,execution:note,source:digest,version:digest,ended:optional(note),outcome:note,
    hypothesis:optional(bool),expectation:note,observation:note,evidence:list(note,512),recovery:list(note,512),gaps:list(note),
    leads:optional(leads),
    followup:optional(list(digest,512)),interpretation:optional(note),suggestion:optional(note),signature:optional(digest),
    candidates:list(note,512),responsible:list(note,512),counterevidence:list(note,512),test:note,
    responsibilities:optional(list(shape({layer:note,anchor:digest,steps:list(note,512),mechanism:note,reason:note,defect:optional(note)}),224)),
    reason:optional(note),mechanism:optional(note),anchor:optional(note),defect:optional(note),confidence:optional(note),
    layers:list(note),steps:list(shape({id:note,action:note,signal:optional(note),verdict:optional(note),criterion:optional(digest),callCount:optional(count),usageRef:optional(digest),
      calls:optional(list(shape({id:digest,action:note,locations:list(note,512),result:note,transport:optional(note),
        acknowledgement:bool,exit:optional({type:'integer',minimum:Number.MIN_SAFE_INTEGER,maximum:Number.MAX_SAFE_INTEGER})}),512)),
      anchors:optional(list(shape({asset:digest,version:digest,location:digest,role:note}),512)),locations:list(note,512),status:note,
      started:optional(note),ended:optional(note),directory:optional(digest),transport:optional(note),
      effects:optional(list(shape({target:digest,before:optional(digest),after:optional(digest),status:note,scope:digest}),512)),
      result:note,effect:note,candidates:list(note),durationMs:optional(count),tokens:optional(count)}),512),
    links:list(shape({from:note,to:note,family:note,basis:note}),4096)}),
  CheckResult: shape({
    candidate:optional(parent),assemblySha256:digest, factsSha256:digest, harnesses:optional(list(ref('Harness'),8)),
    outputVersion: { type: 'integer', const: 2 }, kind: property('check'), checkId: text,
    project: text, cwd: text, configurationAgents: list(agent, 8), agentVersions: versions,
    capabilities: list(shape({ agent, discovery: bool, loadObservation: bool, isolatedExecution: bool }), 8),
    coverage: optional(shape({
      skillRoots: { type: 'array', items: shape({ agent, path: text, origin: enumOf('agent', 'source'),
        status: enumOf('scanned', 'absent', 'partial', 'unconfirmed') }) },
      readFiles: { type: 'array', items: text }, documents: { type: 'array', items: text },
      excluded: { type: 'array', items: shape({ path: text, reason: text }) }, limits: list(text, 16),
    })),
    findings: { type: 'array', items: ref('Finding') }, truncated: bool, previousCheckId: optional(text),
    incomparable:optional(list(note)),changes: optional(shape({ new: count, resolved: count, removed: count, open: count, unmatched: count })),
    summary: optional(shape({
      reportPath: text,
      totals: shape({ passed: count, issue: count, unconfirmed: count, not_applicable: count }),
      matched: count, returned: count,
      coverage: shape({ skillRoots: count, readFiles: count, documents: count, excluded: count }),
    })),
  }),
};

export const references = {actions:[], results:['Evidence', 'AgentId']};
export const records = ['CheckResult', {name:'CheckQuery',action:'check'}, 'DiagnosisResult'];
export const results = ['DiagnosisResult', 'CheckResult'] as const;
