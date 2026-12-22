/** Shared presentation-only locale service. Never localize protocol values or source content. */


export type Locale = 'zh' | 'en';
type Dictionary = Readonly<Record<string,string>>;
type Slots<S extends string> = S extends `${string}{${infer P}}${infer Rest}` ? P | Slots<Rest> : never;
type Arguments<D extends Dictionary,K extends keyof D> = [Slots<D[K]>] extends [never]
  ? [] : [params: Record<Slots<D[K]>, string | number>];
export type Translate<D extends Dictionary> = <K extends keyof D & string>(key: K, ...args: Arguments<D,K>) => string;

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
export class LocaleRuntime<D extends Dictionary> {
  private language: Locale;
  constructor(private readonly dictionaries: {zh:D;en:Record<keyof D,string>},locale: Locale = 'zh') { this.language = locale; }
  getLocale = (): Locale => this.language;
  setLocale(locale: Locale): void {
    if (locale !== 'zh' && locale !== 'en') throw new RangeError(`Unsupported language: ${locale}`);
    this.language = locale;
  }
  /** Stable function identity; reads the active locale on every invocation. */
  t: Translate<D> = (key, ...args) => {
    const params = args[0] as Record<string, string | number> | undefined;
    const language = this.language;
    const dictionary: Dictionary = this.dictionaries[language];
    const template = dictionary[key];
    return template.replace(/\{(\w+)\}/g, (match, name: string) => params && Object.hasOwn(params, name) ? String(params[name]) : match);
  };
}
