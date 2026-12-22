import {t,inLanguage} from './copy/index.js';
import { CoreError } from '@wombat/protocol';
import { matchLocale, resolveLocale, type Locale } from '@wombat/protocol/locale';
/** Resolve language before dispatch. */
export function parseLanguageArgs(argv: readonly string[], environment: NodeJS.ProcessEnv = process.env): { argv: string[]; locale: Locale } {
  const invalid=()=>new CoreError('INVALID_ARGUMENT',inLanguage(matchLocale(explicit)??matchLocale(environment.WOMBAT_LANG)??matchLocale(environment.LANG)??'zh',()=>t('cli.language.invalid')));
  const rest: string[] = [];
  let explicit: string | undefined;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--lang' || arg.startsWith('--lang=')) {
      if (explicit !== undefined) throw invalid();
      explicit = arg === '--lang' ? argv[++index] : arg.slice('--lang='.length);
      if (!explicit || explicit.startsWith('-')) throw invalid();
    } else rest.push(arg);
  }
  const system = environment.LC_ALL || environment.LC_MESSAGES || environment.LANG;
  try {
    return { argv: rest, locale: resolveLocale({ explicit, environment: environment.WOMBAT_LANG,
      languages: [system === 'C' || system === 'POSIX' || system?.startsWith('C.') ? 'en' : system ?? Intl.DateTimeFormat().resolvedOptions().locale] }) };
  } catch { throw invalid(); }
}
