import React, { useEffect, useState } from 'react';
import { render, useApp, useInput, useWindowSize, usePaste } from 'ink';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { act, active, advance, start } from './demo.ts';
import { fits } from './design.tsx';
import { Screen } from './pages.tsx';
import { readLanguageArgs } from '../src/language-args.ts';
import { copy } from './copy.ts';

function options() {
  try {
    return readLanguageArgs(
      process.argv.slice(2),
      process.env,
      (locale) => new Error(copy[locale].invalidLanguage),
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
const { locale: initialLocale, argv } = options();
const report = new URL('../../../../internal/wombat-cli-v2.8/report.html', import.meta.url);
function Preview() {
  const { exit } = useApp();
  const terminal = useWindowSize();
  const [locale, setLocale] = useState(initialLocale);
  const [s, set] = useState(start);
  const busy = active(s);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => set(advance), s.stage === 'checking' ? 550 : 400);
    return () => clearTimeout(timer);
  }, [busy, s.stage, s.step]);
  // Bracketed paste must never be interpreted as a series of choices.
  usePaste(() => {});
  useInput((value, key) => {
    const k = key.escape
      ? 'esc'
      : key.return
        ? 'enter'
        : key.upArrow
          ? 'up'
          : key.downArrow
            ? 'down'
            : key.rightArrow
              ? 'right'
              : value.toLowerCase();
    if (k === 'q' || (k === 'esc' && !s.panel && s.stage === 'home')) {
      exit();
      return;
    }
    if (!fits(terminal) || key.ctrl || key.meta) return;
    if (k === 'e') {
      setLocale((previous) => (previous === 'en' ? 'zh' : 'en'));
      return;
    }
    if (k === 'd' && s.stage === 'diagnosis' && (!s.panel || s.panel === 'issues')) {
      const issue = s.panel === 'issues' ? s.choice : 0;
      if (process.platform === 'darwin' && existsSync(report)) {
        execFile(
          '/usr/bin/open',
          [report.href + '?lang=' + locale + '&view=audit#' + issue],
          { timeout: 5000, maxBuffer: 4096 },
          (error) => {
            if (error)
              set((prev) =>
                prev.stage === 'diagnosis' ? { ...prev, panel: 'issues', choice: issue } : prev,
              );
          },
        );
      } else set({ ...s, panel: 'issues', choice: issue });
      return;
    }
    set((prev) => act(prev, k));
  });
  // Ink installs its raw input listeners in effects. Only show key hints once they are active.
  useEffect(() => setReady(true), []);
  return ready ? <Screen locale={locale} s={s} {...terminal} /> : null;
}

if (!process.stdin.isTTY || !process.stdout.isTTY || argv.includes('--help')) {
  console.log(copy[initialLocale].usage);
} else {
  const app = render(<Preview />, { alternateScreen: true, interactive: true });
  await app.waitUntilExit();
}
