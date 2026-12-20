// Copyright 2026 Google LLC
// Licensed under the Apache License, Version 2.0.
// Adapted from google-research/harness2@6868817518876de8fd170c6a8354daca273b6191
// harness2/benchmarks/workbuddy.py for Wombat's versioned assets and structured replies.

import type {Domain} from '../types.js';

export const office:Domain={
  base:{
    work:`Office and workspace operations over supplied files: extracting, reconciling, transforming or documenting data and producing exact spreadsheets, documents, JSON, reports or other requested files. Execution boundaries in the request—such as read-only or offline work—are part of the job.`,
    domainWord:`office-work category`,
    invLevers:`- inventory every supplied source and restriction, establish the authoritative copy and record deduplication or filtering rules before calculating
- create exact requested files, sheet names, columns and schemas early; use code for repeatable transformation and arithmetic when allowed
- preserve source files, formulas, encodings and read-only boundaries; do not invent an external call the task forbids
- reopen outputs with an independent reader and verify formulas, types, non-empty values, totals and cross-format consistency`,
    domLevers:`- encode reusable mechanics for document extraction, evidence-backed repository explanation, data cleaning, reconciliation, aggregation and office-file construction
- make source locations and transformation lineage reviewable
- preserve exact field order, naming, units, date rules and null semantics requested by the user`,
    yardstick:`Did it obey the workspace boundary, use every material source, apply cleaning and calculation rules reproducibly, write the exact artifacts and validate their contents and structure after writing?`,
    deliverableWord:`workspace artifact`,
    domainGuidance:'',
    selectionChecks:`Prefer the artifacts that obey read/write and network boundaries; contain every required file, sheet, column and section; preserve source meaning and formulas; apply stated filters, joins and calculations correctly; expose missing or conflicting data; and reopen successfully in their real format.`,
    selectionLead:'',
    selectionConformance:`full`,
  },
  categories:{
    'doc-ops':`CATEGORY LENS — DOCUMENT OPERATIONS. Extract exact fields with source locations, preserve canonical names and schema order, separate missing from zero or not-applicable, and keep generated documents readable as well as machine-usable.`,
    'automation-workdir':`CATEGORY LENS — WORKSPACE EXPLORATION. Respect read-only and offline boundaries, examine source, docs, configuration, schema, examples and outputs together, and support every interface or behavior claim with a workspace path.`,
    'data-file-ops':`CATEGORY LENS — DATA FILE OPERATIONS. Define deduplication, null filtering, join keys, periods, denominators and aggregation rules first; reconcile control totals and deliver populated workbooks with exact requested sheets.`,
  },
};
