import { CoreError } from '@wombat/runtime/contracts';
import type { ModelSettings } from '@wombat/runtime';

export interface DshModelRoute {
  readonly provider: string;
  readonly model: string;
  readonly canonical: string;
}

const SEGMENT = /^[a-z0-9][a-z0-9._:-]{0,127}$/i;
const PROVIDER = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

export function parseDshModelRoute(spec: string): DshModelRoute {
  const trimmed = spec.trim();
  const slash = trimmed.indexOf('/');
  if (slash <= 0 || slash !== trimmed.lastIndexOf('/')) {
    throw new CoreError(
      'MODEL_PROFILE_UNSUPPORTED',
      'DSH requires a provider/model route (for example, deepseek-official/deepseek-flash).',
    );
  }
  const provider = trimmed.slice(0, slash);
  const model = trimmed.slice(slash + 1);
  if (!PROVIDER.test(provider) || !SEGMENT.test(model)) {
    throw new CoreError('MODEL_PROFILE_UNSUPPORTED', 'Invalid DSH provider/model route.');
  }
  return { provider, model, canonical: `${provider}/${model}` };
}

export function validateDshModelSettings(settings?: ModelSettings): { reasoningEffort?: string } {
  if (!settings) return {};
  if (settings.speed !== undefined) {
    throw new CoreError(
      'MODEL_PROFILE_UNSUPPORTED',
      'DSH does not support Codex service tiers or fast speed.',
    );
  }
  if (settings.effort !== undefined) {
    if (!/^[a-z0-9_-]{1,32}$/i.test(settings.effort)) {
      throw new CoreError('MODEL_PROFILE_UNSUPPORTED', 'Invalid DSH reasoningEffort value.');
    }
    return { reasoningEffort: settings.effort };
  }
  return {};
}
