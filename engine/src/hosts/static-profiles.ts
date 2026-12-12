import type { Host } from '../infra/workspace-inventory.js';
import type { StaticHostProfile } from './ports.js';
import { codexStatic } from './codex/static.js';
import { claudeStatic } from './claude-code/static.js';
import { dshStatic } from './dsh/static.js';

export const staticProfiles: Record<Host, StaticHostProfile> = {
  codex: codexStatic,
  'claude-code': claudeStatic,
  dsh: dshStatic,
};
