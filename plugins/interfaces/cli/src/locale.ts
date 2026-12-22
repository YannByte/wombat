import {t,inLanguage} from './copy/index.js';
import { CoreError } from '@wombat/protocol';
import { matchLocale, resolveLocale, type Locale } from '@wombat/protocol/locale';
function systemLanguage(env:NodeJS.ProcessEnv){
  const system=[env.LC_ALL,env.LC_MESSAGES,env.LANG].find(value=>value?.trim())?.trim();
  if(!system)return Intl.DateTimeFormat().resolvedOptions().locale;
  return /^(?:C|POSIX)(?:[.@]|$)/i.test(system)?'en':system;
}

/** Resolve language before dispatch, including errors in the language option. */
export function parseLanguageArgs(argv: readonly string[], environment: NodeJS.ProcessEnv = process.env): { argv: string[]; locale: Locale } {
  const languages=[systemLanguage(environment)];
  const invalid=()=>{
    const language=matchLocale(explicit)??matchLocale(environment.WOMBAT_LANG)??resolveLocale({languages});
    return new CoreError('INVALID_ARGUMENT',inLanguage(language,()=>t('cli.language.invalid')));
  };
  const rest: string[] = [];
  let explicit: string | undefined;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if(arg==='--'){rest.push(...argv.slice(index));break;}
    if (arg === '--lang' || arg.startsWith('--lang=')) {
      if (explicit !== undefined) throw invalid();
      explicit = arg === '--lang' ? argv[++index] : arg.slice('--lang='.length);
      if (!explicit || explicit.startsWith('-')) throw invalid();
    } else rest.push(arg);
  }
  try {
    return { argv: rest, locale: resolveLocale({ explicit, environment: environment.WOMBAT_LANG,languages }) };
  } catch { throw invalid(); }
}
