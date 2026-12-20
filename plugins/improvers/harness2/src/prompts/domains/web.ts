// Copyright 2026 Google LLC
// Licensed under the Apache License, Version 2.0.
// Adapted from google-research/harness2@6868817518876de8fd170c6a8354daca273b6191
// harness2/benchmarks/workbuddy.py for Wombat's versioned assets and structured replies.

import type {Domain} from '../types.js';

export const web:Domain={
  base:{
    work:`Building or repairing a self-contained web artifact from supplied assets and requirements. The delivered package must load in the stated environment and communicate through its rendered, interactive result; source code that never builds or renders is unfinished work.`,
    domainWord:`web-work category`,
    invLevers:`- inventory starter code, public assets, runtime and exact output paths before choosing a stack
- establish a runnable skeleton early, then inspect the rendered result at target viewport sizes
- check build/load errors, console output, missing assets and each named interaction; keep delivery self-contained
- verify keyboard, focus, state transitions and responsive behavior where the request makes them relevant`,
    domLevers:`- encode mechanics for the component family: data visualisation, durable UI state, accessible controls, document conversion, analytical reporting or frontend tests
- treat labels, axes, units, visual hierarchy, semantics and interaction feedback as functional information
- derive content and data from supplied assets; never substitute plausible sample content`,
    yardstick:`Did it deliver at the exact runnable path, load without errors or missing assets, render the supplied content legibly, implement every named interaction and inspect the result rather than source alone?`,
    deliverableWord:`web artifact`,
    domainGuidance:'',
    selectionChecks:`Prefer the artifact that runs directly from the required path; renders without blank states, broken assets or console failures; preserves supplied data and meaning; implements every requested state and interaction; remains readable and usable across relevant viewports and input methods; and feels complete rather than like a static mock-up.`,
    selectionLead:`DOES IT WORK. Judge the artifact as something that RUNS, before anything about its shape or tidiness. Where a candidate directory holds rendered evidence, OPEN IT FIRST -- it shows what the artifact actually produced. Then read the source for what the images cannot show: does every named interaction have a handler that is actually wired up, is state re-rendered after it changes, are events bound to elements that exist, do referenced assets and paths resolve, would anything here throw on load? A candidate that renders and behaves correctly beats a tidier one that does not, and a broken interaction outweighs any number of cosmetic or inventory differences.`,
    selectionConformance:`full`,
  },
  categories:{
    'data-visualization':`CATEGORY LENS — DATA VISUALISATION. Preserve data values and definitions; verify scales, units, axes, legends, tooltips and empty states; keep comparisons readable and accessible without relying on color alone.`,
    'page-interaction':`CATEGORY LENS — PAGE INTERACTION. Model state transitions explicitly, including refresh or persistence rules, validation, disabled and error states, keyboard operation and feedback after every action.`,
    'analytical-report':`CATEGORY LENS — ANALYTICAL REPORT. Build one traceable evidence chain from supplied logs, metrics or feedback to a narrow finding, impact, remediation, validation and release recommendation; do not produce a generic dashboard.`,
    'page-implementation':`CATEGORY LENS — PAGE IMPLEMENTATION. Honour the required runtime and packaging path, build before delivery, remove external dependency surprises and test the page from a clean static-server start.`,
    'visual-design':`CATEGORY LENS — VISUAL DESIGN. Use coherent tokens, hierarchy, spacing, typography, contrast and responsive composition; preserve visible focus and semantic states, and make variants complete systems rather than color swaps.`,
    'document-conversion':`CATEGORY LENS — DOCUMENT CONVERSION. Preserve source structure and meaning—headings, tables, code, links and media notes—without summarising; provide a concrete transformation ledger for non-trivial choices.`,
    'code-testing':`CATEGORY LENS — FRONTEND TESTING. Import and exercise the real component or a thin adapter, cover named positive and negative cases with meaningful fixtures, keep the package runnable offline and prove the suite executes.`,
  },
};
