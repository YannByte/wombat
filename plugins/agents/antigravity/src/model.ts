import { CoreError } from '@wombat/runtime/contracts';
import type { ModelSettings } from '@wombat/runtime';

export const ANTIGRAVITY_EFFORTS = ['none', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type AntigravityEffort = (typeof ANTIGRAVITY_EFFORTS)[number];

const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;
const EFFORT_SET = new Set<string>(ANTIGRAVITY_EFFORTS);

export function validateAntigravityModel(model: string): string {
  const trimmed = model.trim();
  if (!trimmed || !MODEL_PATTERN.test(trimmed)) {
    throw new CoreError('INVALID_ARGUMENT', 'Antigravity model identifier is invalid.');
  }
  return trimmed;
}

export function validateAntigravityModelSettings(settings?: ModelSettings): { effort?: AntigravityEffort } {
  if (!settings) return {};
  if (settings.speed !== undefined) {
    throw new CoreError('MODEL_PROFILE_UNSUPPORTED', 'Antigravity does not support speed tiers such as fast.');
  }
  if (settings.effort !== undefined) {
    if (!EFFORT_SET.has(settings.effort)) {
      throw new CoreError(
        'MODEL_PROFILE_UNSUPPORTED',
        `Unsupported Antigravity reasoning effort "${settings.effort}". Supported values: ${ANTIGRAVITY_EFFORTS.join(', ')}.`,
      );
    }
    return { effort: settings.effort as AntigravityEffort };
  }
  return {};
}
