import {en as en_tui} from './tui/en.js';
import {zh as zh_tui} from './tui/zh.js';
import {AsyncLocalStorage} from 'node:async_hooks';
import {LocaleRuntime,type Locale,type Translate as Translator} from '../language.js';
import {zh as zh_workspace} from './workspace/zh.js';
import {zh as zh_common} from './common/zh.js';
import {zh as zh_maintenance} from './maintenance/zh.js';
import {zh as zh_diagnose} from './diagnose/zh.js';
import {zh as zh_tasks} from './tasks/zh.js';
import {zh as zh_review} from './review/zh.js';
import {en as en_workspace} from './workspace/en.js';
import {en as en_common} from './common/en.js';
import {en as en_maintenance} from './maintenance/en.js';
import {en as en_diagnose} from './diagnose/en.js';
import {en as en_tasks} from './tasks/en.js';
import {en as en_review} from './review/en.js';

const zh = {...zh_workspace,...zh_common,...zh_maintenance,...zh_diagnose,...zh_tasks,...zh_review,...zh_tui};
const en = {...en_workspace,...en_common,...en_maintenance,...en_diagnose,...en_tasks,...en_review,...en_tui};

export type MessageKey = keyof typeof zh;
const languages=new AsyncLocalStorage<LocaleRuntime<typeof zh>>();
const fallback = new LocaleRuntime({zh,en});
export const t:Translator<typeof zh>=(key,...args)=>(languages.getStore()??fallback).t(key,...args);
export function inLanguage<T>(language:Locale,run:()=>T) {
  return languages.run(new LocaleRuntime({zh,en},language),run);
}

export const locale=()=>(languages.getStore()??fallback).getLocale();
const plurals={zh:new Intl.PluralRules('zh'),en:new Intl.PluralRules('en')};
export function plural(count:number) {
  return plurals[locale()].select(count)==='one'?'one':'other';
}

/** Translate only known display labels. Protocol values and external text stay intact. */
export function label(value:string,category:'label'|'field'|'rule'='label') {
  return knownLabel(value,category)??value;
}
export function knownLabel(value:string,category:'label'|'field'|'rule'='label') {
  const key=`cli.${category}.${value}` as Extract<MessageKey,`cli.${'label'|'field'|'rule'}.${string}`>;
  return Object.hasOwn(zh,key)?t(key):undefined;
}
