// Copyright 2026 Google LLC
// Licensed under the Apache License, Version 2.0.
// Adapted from google-research/harness2@6868817518876de8fd170c6a8354daca273b6191
// harness2/core/spec.py for Wombat's versioned assets and structured replies.

// Only the method interprets the built-in domain fields.
export interface DomainPrompts {
  readonly work:string;
  readonly domainWord:string;
  readonly deliverableWord:string;
  readonly invLevers:string;
  readonly domLevers:string;
  readonly yardstick:string;
  readonly domainGuidance:string;
  readonly selectionChecks:string;
  readonly selectionLead:string;
  readonly selectionConformance:'full'|'value_only';
}

export interface Domain {
  readonly base:DomainPrompts;
  readonly categories:Readonly<Record<string,string>>;
}
