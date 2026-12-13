/** Shared presentation-only locale service. Never localize protocol values or source content. */
import { zh } from './zh.js';
import { en } from './en.js';
export type Locale = 'zh' | 'en';
export type MessageKey = keyof typeof zh;
type Slots<S extends string> = S extends `${string}{${infer P}}${infer Rest}` ? P | Slots<Rest> : never;
type Arguments<K extends MessageKey> = [Slots<(typeof zh)[K]>] extends [never]
  ? [] : [params: Record<Slots<(typeof zh)[K]>, string | number>];
export type Translate = <K extends MessageKey>(key: K, ...args: Arguments<K>) => string;
const dictionaries = { zh, en };
export function matchLocale(value: string | undefined): Locale | undefined {
  const language = value?.trim().toLowerCase().split(/[-_.@]/)[0];
  return language === 'zh' || language === 'en' ? language : undefined;
}
/** Explicit CLI choice, environment choice, ordered system languages, then Chinese default. */
export function resolveLocale(options: { explicit?: string; environment?: string; languages?: readonly string[] } = {}): Locale {
  for (const value of [options.explicit, options.environment]) {
    if (value !== undefined) {
      const matched = matchLocale(value);
      if (!matched) throw new RangeError(`Unsupported language: ${value}; expected zh or en`);
      return matched;
    }
  }
  for (const value of options.languages ?? []) {
    const matched = matchLocale(value);
    if (matched) return matched;
  }
  return 'zh';
}
export class LocaleRuntime {
  private language: Locale;
  constructor(locale: Locale = 'zh') { this.language = locale; }
  getLocale = (): Locale => this.language;
  setLocale(locale: Locale): void {
    if (locale !== 'zh' && locale !== 'en') throw new RangeError(`Unsupported language: ${locale}`);
    this.language = locale;
  }
  /** Stable function identity; reads the active locale on every invocation. */
  t: Translate = (key, ...args) => {
    const params = args[0] as Record<string, string | number> | undefined;
    const language = this.language;
    const dictionary: Readonly<Record<string, string>> = dictionaries[language];
    const template = dictionary[key] ?? en[key] ?? key;
    return template.replace(/\{(\w+)\}/g, (match, name: string) => params && Object.hasOwn(params, name) ? String(params[name]) : match);
  };
}
/** One presentation session per CLI process; independent runtimes are available to other agents. */
export const locale = new LocaleRuntime();
export const t = locale.t;
