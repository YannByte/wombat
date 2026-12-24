import { createContext, useContext } from 'react';
import stringWidth from 'string-width';
import type { Locale } from '../src/language.ts';
import { zh } from './zh.ts';
import { en } from './en.ts';

export const copy = { zh, en };
export const Language = createContext<Locale>('zh');
export function useCopy() {
  return copy[useContext(Language)];
}

// Prefer the fullest wording that fits the remaining terminal cells.
export function fit(width: number, variants: string[]) {
  return (
    variants.find((text) => text.split('\n').every((line) => stringWidth(line) <= width)) ??
    variants[variants.length - 1]
  );
}
