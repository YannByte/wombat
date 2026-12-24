import { t, inLanguage } from './copy/index.js';
import { CoreError } from '@wombat/runtime/contracts';
import { readLanguageArgs } from './language-args.js';

export function parseLanguageArgs(
  argv: readonly string[],
  environment: NodeJS.ProcessEnv = process.env,
) {
  return readLanguageArgs(
    argv,
    environment,
    (language) =>
      new CoreError(
        'INVALID_ARGUMENT',
        inLanguage(language, () => t('cli.language.invalid')),
      ),
  );
}
