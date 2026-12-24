import React from 'react';
import { Box, Text } from 'ink';
import {
  Brand,
  Header,
  Rule,
  Keys,
  fits,
  keyRows,
  layout,
  tone as t,
  type Size,
  type Shortcut,
} from './design.tsx';
import { findings, projects, scan, verification, type State } from './demo.ts';

import stringWidth from 'string-width';
import { Language, useCopy, fit, copy } from './copy.ts';
import type { Locale } from '../src/language.ts';
function Home({ s, w, space }: { s: State; w: number; space: number }) {
  const c = useCopy();
  const nameWidth = w >= 56 ? 16 : 10;
  const textWidth = w - nameWidth - (w >= 56 ? 9 : 6);
  const menu = [
    [c.diag, fit(textWidth, c.findFirst)],
    [c.improve, fit(textWidth, c.testChange)],
    [c.history, fit(textWidth, c.follow)],
  ];
  const prefix = projects[s.project] + ' · ';
  const withProject = w >= 54;
  const action = 'V ' + c.see + ' ›';
  const label = c.last + ' · ';
  const available = w - stringWidth(c.commit + action) - 3;
  const showLast = available >= stringWidth(label + c.observation[0]);
  const compact = w < 41 || space < 14;
  const recent = !s.project;
  // The standard menu has a three-line highlight. In a short terminal
  // the highlight shrinks before the menu loses its separating lines.
  const rowHeight = space >= 18 ? 3 : 1;
  const rowGap = rowHeight === 1 && space >= 11 ? 1 : 0;
  const spare = space - (rowHeight === 3 ? 18 : compact ? 11 : 14);
  return (
    <Box flexDirection="column" paddingTop={1} paddingBottom={spare >= 2 ? 1 : 0}>
      <Brand compact={compact} />
      <Box flexDirection="column" marginTop={spare >= 3 ? 2 : 1} gap={rowGap}>
        {menu.map(([name, description], i) => {
          const on = i === s.selected;
          return (
            <Box
              key={name}
              backgroundColor={on ? t.active : undefined}
              height={rowHeight}
              alignItems="center"
            >
              <Box width={w >= 56 ? 9 : 6} alignItems="center">
                <Box width={1} height={rowHeight}>
                  <Text color={t.orange}>{on ? (rowHeight === 3 ? '▎\n▎\n▎' : '▎') : ' '}</Text>
                </Box>
                <Text color={on ? t.orange : t.dim} bold={on}>
                  {w >= 56 ? ' ' : ''}
                  {on ? '❯ ' : '  '}
                  {i + 1}
                </Text>
              </Box>
              <Box width={nameWidth}>
                <Text bold color={on ? t.orange : t.ink}>
                  {name}
                </Text>
              </Box>
              <Text bold={on} color={on ? t.pale : t.dim}>
                {description}
              </Text>
            </Box>
          );
        })}
      </Box>
      <Box flexDirection="column" marginTop={spare >= 1 ? 1 : 0}>
        <Text color={t.dim}>
          {withProject ? prefix : ''}
          {fit(w - (withProject ? stringWidth(prefix) : 0), c.local)}
        </Text>
        {recent && (
          <>
            <Rule w={w} />
            <Box justifyContent="space-between">
              <Text color={t.dim}>
                {showLast ? label : ''}
                <Text color={t.ink} bold>
                  {c.commit}
                </Text>
                {'  '}
                {fit(available - (showLast ? stringWidth(label) : 0), c.observation)}
              </Text>
              <Text color={t.orange} bold>
                {action}
              </Text>
            </Box>
          </>
        )}
      </Box>
    </Box>
  );
}
function Metric({ w }: { w: number }) {
  const c = useCopy();
  const unit = w >= 84 ? 4 : w >= 56 ? 3 : 2;
  const size = 12 * unit - 1;
  return (
    <Box alignItems="center" justifyContent="space-between">
      <Box flexDirection="column" width={size}>
        <Box columnGap={1}>
          {Array.from({ length: 12 }, (_, i) =>
            i < 8 ? (
              <Box key={i} width={unit - 1} height={1} backgroundColor={t.mint}>
                <Text color={t.mint}>{'█'.repeat(unit - 1)}</Text>
              </Box>
            ) : (
              <Text key={i} backgroundColor={t.active} color={t.orange}>
                {'╱'.repeat(unit - 1)}
              </Text>
            ),
          )}
        </Box>
        <Box justifyContent="space-between">
          <Text color={t.mint}>{fit(size - stringWidth(c.missed) - 1, c.both)}</Text>
          <Text color={t.orange}>{c.missed}</Text>
        </Box>
      </Box>
      {w >= 46 && <Text color={w >= 72 ? t.ink : t.dim}>{fit(w - size - 2, c.risk)}</Text>}
    </Box>
  );
}
function Examples({ w }: { w: number }) {
  const c = useCopy();
  const full = w >= 64;
  return (
    <Box flexDirection="column">
      {[false, true].map((both) => (
        <Box key={String(both)}>
          <Box width={w >= 60 ? 19 : 17}>
            <Text color={t.dim}>{both ? c.task21 : c.task08}</Text>
          </Box>
          <Text color={t.ink}>
            {full ? 'bash install.sh ' : ''}--help
            {both && <Text color={t.mint}>{full ? ' · bash install.sh -h' : ' · -h'}</Text>}
          </Text>
        </Box>
      ))}
    </Box>
  );
}
function Note({ children, quiet = false }: { children: React.ReactNode; quiet?: boolean }) {
  return (
    <Box
      flexDirection="column"
      paddingLeft={1}
      borderStyle="single"
      borderColor={quiet ? t.amber : t.orange}
      borderBackgroundColor={t.canvas}
      borderRight={false}
      borderTop={false}
      borderBottom={false}
    >
      {children}
    </Box>
  );
}
function Permission({ w, small }: { w: number; small: boolean }) {
  const c = useCopy();
  const inner = w - 2;
  const prefix = fit(inner - stringWidth(c.cost + c.costNote.at(-1)), c.costPrefix);
  const note = fit(inner - stringWidth(prefix + c.cost), c.costNote);
  return (
    <Note quiet>
      <Text color={t.dim}>{w >= 59 ? fit(inner, c.materials) : c.shortMaterials}</Text>
      {w < 59 && <Text color={t.dim}>{c.related}</Text>}
      <Text color={t.ink}>
        <Text color={t.orange} bold>
          {prefix}
          {c.cost}
        </Text>
        {note}
      </Text>
      {!small && w >= 59 && <Text color={t.dim}>{fit(inner, c.breakdown)}</Text>}
    </Note>
  );
}
function Diagnosis({ w, space }: { w: number; space: number }) {
  const c = useCopy();
  const [lead, highlight, tail] = stringWidth(c.headline.join('')) <= w ? c.headline : c.headlineShort;
  const small = space < 16;
  // Keep the observation, evidence and cost together. Only spend spare
  // rows on the separators between groups, never inside a paragraph.
  // Narrow screens always need a third line for the material being shared.
  const permissionRows = small && w >= 59 ? 2 : 3;
  const gaps = space - (small ? 8 : 9) - permissionRows;
  return (
    <Box flexDirection="column" paddingTop={gaps >= 6 ? 1 : 0} paddingBottom={gaps >= 7 ? 1 : 0}>
      <Text color={t.dim}>{fit(w, c.count)}</Text>
      <Box flexDirection="column" marginTop={gaps >= 3 ? 1 : 0} gap={gaps >= 8 ? 1 : 0}>
        <Box justifyContent="space-between">
          <Text color={t.orange} bold>
            {c.top}
          </Text>
          <Text color={t.dim}>{c.period}</Text>
        </Box>
        <Text color={t.ink} bold>
          {lead}
          <Text color={t.orange}>{highlight}</Text>
          {tail}
        </Text>
      </Box>
      <Box flexDirection="column" marginTop={gaps >= 4 ? 1 : 0} gap={gaps >= 5 ? 1 : 0}>
        <Metric w={w} />
        <Examples w={w} />
      </Box>
      <Box flexDirection="column" marginTop={gaps >= 1 ? 1 : 0} gap={gaps >= 2 ? 1 : 0}>
        <Note>
          <Text color={t.ink}>{fit(w - 2, c.advice)}</Text>
          {!small && <Text color={t.dim}>{fit(w - 2, c.protect)}</Text>}
        </Note>
        <Permission w={w} small={small} />
      </Box>
    </Box>
  );
}
function Panel({ s, w, space }: { s: State; w: number; space: number }) {
  const locale = React.useContext(Language);
  const c = copy[locale];
  const title = (text: string) => (
    <Text bold color={t.orange}>
      {text}
    </Text>
  );
  const line = (text: string) => <Text color={t.ink}>{text}</Text>;
  const sel = (i: number, label: string) => (
    <Box key={i} backgroundColor={i === s.choice ? t.active : undefined}>
      <Text color={i === s.choice ? t.orange : t.ink} wrap="truncate-end">
        {i === s.choice ? '❯  ' : '   '}
        {label}
      </Text>
    </Box>
  );
  const gap = space > 15 ? 1 : 0;
  switch (s.panel) {
    case 'last':
      return (
        <Box flexDirection="column" gap={1}>
          {title(c.last + ' · ' + c.commit)}
          {line(c.lastDetail)}
          {line(c.beforeAfter)}
          <Text color={t.dim}>{c.different}</Text>
        </Box>
      );
    case 'projects':
      return (
        <Box flexDirection="column" gap={gap}>
          {title(c.choose)}
          {projects.map((name, i) => sel(i, i === 2 ? '~/Lab/notes' : '~/Projects/' + name))}
        </Box>
      );
    case 'issues': {
      const n = Math.max(2, Math.min(findings.length, space - 7));
      const first = Math.min(Math.max(0, s.choice - Math.floor(n / 2)), findings.length - n);
      return (
        <Box flexDirection="column" gap={gap}>
          {title(c.findings + '  ·  ' + (s.choice + 1) + ' / 12')}
          <Box flexDirection="column">
            {findings
              .slice(first, first + n)
              .map((f, i) =>
                sel(first + i, (f.affected + ' / ' + f.tasks).padEnd(10) + f.title[locale]),
              )}
          </Box>
          <Text color={t.dim}>{findings[s.choice].tip[locale]}</Text>
        </Box>
      );
    }
    case 'scope':
      return (
        <Box flexDirection="column" gap={1}>
          {title(c.range)}
          {line(c.scopeCount)}
          {line(c.scopeDetail)}
          <Text color={t.dim}>{c.mock}</Text>
        </Box>
      );
    case 'suggestion':
      return (
        <Box flexDirection="column" gap={space >= 17 ? 1 : 0}>
          <Box justifyContent="space-between">
            {title(fit(w - stringWidth(c.noChange) - 1, c.unverified))}
            <Text color={t.dim}>{c.noChange}</Text>
          </Box>
          {line(fit(w, c.afterEdit))}
          <Box flexDirection="column" gap={gap}>
            {title('scripts/AGENTS.md  +3')}
            <Box flexDirection="column" backgroundColor={t.added}>
              {(c.patch.every((x) => stringWidth(x) + 2 <= w) ? c.patch : c.patchShort).map((x) => (
                <Text key={x} color={t.mint}>
                  + {x}
                </Text>
              ))}
            </Box>
          </Box>
          {space >= 16 && <Text color={t.dim}>{fit(w, c.testCases)}</Text>}
          <Permission w={w} small={space < 16} />
        </Box>
      );
    case 'help':
      return (
        <Box flexDirection="column" gap={1}>
          {title(c.helpTitle)}
          {line(c.helpKeys)}
          {line(c.moreKeys)}
          {line(c.helpText)}
        </Box>
      );
  }
  if (s.stage === 'files' || s.stage === 'empty') {
    return (
      <Box flexDirection="column" gap={1}>
        {title(s.stage === 'empty' ? c.empty : c.filesOnly)}
        {line(!s.project ? c.fileIssue : s.project === 1 ? c.clean : c.noTasks)}
        {!s.project && <Text color={t.dim}>{c.unknown}</Text>}
      </Box>
    );
  }
  if (s.stage === 'checked')
    return (
      <Box flexDirection="column" gap={1}>
        {title(c.done)}
        {line(c.retained)}
        <Text color={t.mint}>{c.summary}</Text>
        <Text color={t.dim}>{c.unchanged}</Text>
      </Box>
    );
  const steps = s.stage === 'checking' ? verification : scan;
  return (
    <Box flexDirection="column" gap={1}>
      {title(s.stage === 'checking' ? c.checking : c.scanning)}
      <Box flexDirection="column">
        {steps.slice(Math.max(0, s.step - 4), s.step).map((x) => (
          <Text key={x.en} color={t.mint}>
            ✓ {x[locale]}
          </Text>
        ))}
        {line('›  ' + steps[s.step][locale] + '…')}
      </Box>
      <Text color={t.dim}>
        {s.step + 1} / {steps.length} {projects[s.project]}
      </Text>
    </Box>
  );
}
function keys(s: State, w: number, c: typeof copy.zh): Shortcut[] {
  const english = c === copy.en;
  const back: Shortcut = ['Esc', c.back];
  const view: Shortcut = ['[D]', w >= (english ? 82 : 69) ? c.view : c.report];
  if (s.panel === 'issues') return [['↑↓', c.move], view, back];
  if (s.panel === 'projects') return [['↑↓', c.move], ['Enter', c.select], back];
  if (s.panel === 'suggestion')
    return [
      ['[Y]', c.draft],
      ['Esc', w < 46 ? c.back : c.backDiag],
      ['Q', c.quit],
    ];
  if (s.panel) return [back];
  switch (s.stage) {
    case 'home':
      return w < (english ? 60 : 55)
        ? [
            ['↑↓', c.move],
            ['↵', c.shortGo],
            ['P', w < 43 ? c.shortProject : c.project],
            ['S', c.files],
            ['Q', c.quit],
          ]
        : [
            ['↑↓', c.move],
            ['Enter', c.go],
            ['P', c.switchProject],
            ['S', c.fileShortcut],
            ['Q', c.quit],
          ];
    case 'diagnosis':
      return [
        ['[Y]', c.draft],
        ['[P]', c.preview],
        ['[L]', c.list],
        view,
        ['Esc', w >= 68 ? c.home : c.back],
      ];
    case 'scanning':
    case 'checking':
      return [['Esc', c.stop]];
    case 'files':
      return [['1', c.tasks], back];
    case 'empty':
      return [['P', c.switchProject], back];
    case 'checked':
      return [back];
  }
}
export function Screen({ locale = 'zh', ...props }: { locale?: Locale; s: State } & Size) {
  return (
    <Language.Provider value={locale}>
      <Page {...props} />
    </Language.Provider>
  );
}
function Page({ s, columns, rows }: { s: State } & Size) {
  const c = useCopy();
  const { w, h, inset } = layout({ columns, rows });
  const tooSmall = !fits({ columns, rows });
  if (tooSmall)
    return (
      <Text color={t.orange} wrap="truncate-end">
        {c.resize}
      </Text>
    );
  const home = s.stage === 'home' && !s.panel;
  const diag = s.stage === 'diagnosis' && !s.panel;
  const groups = keyRows(keys(s, w, c), w);
  const pad = h >= 21 ? 1 : 0;
  const section =
    s.panel === 'projects'
      ? c.switchProject
      : s.panel === 'last'
        ? c.last
        : s.panel === 'help'
          ? c.help
          : s.stage === 'home'
            ? ''
            : c.diag;
  const showRule = !diag;
  const note = s.hint && home;
  const space = h - pad - 1 - groups.length - Number(showRule) - Number(!!note);
  const path = s.project === 2 ? '~/Lab/notes' : '~/Projects/' + projects[s.project];
  return (
    <Box width={columns} height={h} backgroundColor={t.canvas} paddingX={inset}>
      <Box width={w} paddingTop={pad} flexDirection="column">
        <Header path={path} section={section} w={w} />
        {home ? (
          <Home s={s} w={w} space={space} />
        ) : diag ? (
          <Diagnosis w={w} space={space} />
        ) : (
          <Box flexDirection="column" marginTop={space >= 17 ? 1 : 0} marginBottom={space >= 17 ? 1 : 0}>
            <Panel s={s} w={w} space={space} />
          </Box>
        )}
        {note && (
          <Text color={t.orange} wrap="truncate-end">
            {c.hint}
          </Text>
        )}
        {showRule && <Rule w={w} />}
        <Keys groups={groups} primary={diag || s.panel === 'suggestion'} />
      </Box>
    </Box>
  );
}
