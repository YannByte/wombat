// Copyright 2026 Google LLC
// Licensed under the Apache License, Version 2.0.
// Adapted from google-research/harness2@6868817518876de8fd170c6a8354daca273b6191
// harness2/benchmarks/workbuddy.py for Wombat's versioned assets and structured replies.

import {CoreError} from '@wombat/protocol/contracts';
import type {MethodOptions} from '@wombat/improvement';
import {general} from './general.js';
import {code} from './code.js';
import {web} from './web.js';
import {office} from './office.js';

const normalize=(name:string)=>name.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'');

function builtin(name:string) {
  switch (name) {
    case 'general': return general;
    case 'code': return code;
    case 'web': return web;
    case 'office': return office;
    default: throw new CoreError('INVALID_ARGUMENT','Unknown built-in Harness² domain.');
  }
}

// Only canonical identifiers survive planning. Never interpolate raw option text.
export function resolveDomain({domain='general',category}:MethodOptions={}) {
  if (typeof domain!=='string' || category!==undefined && typeof category!=='string')
    throw new CoreError('INVALID_ARGUMENT','Supply a domain and optional category by name.');
  const id=normalize(domain);
  const {base,categories}=builtin(id);
  const match=category && (Object.hasOwn(categories,category)?category:
    Object.keys(categories).find(key=>normalize(key)===normalize(category)));
  const guidance=match?categories[match]:'';
  const domainGuidance=[base.domainGuidance,guidance].map(text=>text.trim()).filter(Boolean).join('\n\n');
  const options:MethodOptions={domain:id};
  if (match) options.category=match;
  return {options,prompts:{...base,domainGuidance}};
}
