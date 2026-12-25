import wrapAnsi from 'wrap-ansi';
import React from 'react';
import { Box, Text } from 'ink';
import width from 'string-width';
import { basename } from 'node:path';
import { type Locale } from '../language.js';
import { t } from '../copy/index.js';
import { cliErrorOutput } from '../render/cli-error.js';
import { Mark, Menu, Rule, Keys, fits, layout, keyRows, tone, type Shortcut, type Size } from './design.js';
import { coverage, evidence, title, type Selection } from './diagnosis.js';
import { enabled, outcomeLines, planLines, type Plan, type Outcome } from './verification.js';

export type State = {
  page:
    'home' | 'project' | 'model' | 'diagnosis' | 'list' | 'advice' | 'review' | 'receipt' | 'report' | 'info';
  locale: Locale;
  cwd: string;
  project?: string;
  manual?: boolean;
  latest?: { id: string; total: number };
  choice: number;
  offset: number;
  input: string;
  error?: unknown;
  info?: string;
  busy?: string;
  diff?: string;
  selection?: Selection;
  plan?: Plan;
  result?: Outcome;
  receipt?: string;
  file?: string;
  stale?: boolean;
  fromList?: boolean;
};
export const clean = (s: string) =>
  s.replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/g, '�');
export function wrap(value: string, w: number) {
  return clean(value).split('\n').flatMap(line=>width(line)<=w?[line]:
    wrapAnsi(line,Math.max(1,w),{hard:true}).split('\n'));
}

function body(s: State) {
  if (s.busy) {
    if (s.busy === 'drafting' || s.busy === 'candidate')
      return [t(('cli.tui.' + s.busy) as 'cli.tui.drafting')];
    if (s.busy === 'testing')
      return [t(s.plan?.kind === 'rule' ? 'cli.tui.ruleRunning' : 'cli.tui.runningBaseline')];
    const name =
      s.busy === 'diagnosis.files'
        ? 'files'
        : s.busy === 'diagnosis.history'
          ? 'history'
          : s.busy === 'diagnosis.evidence'
            ? 'evidence'
            : s.busy === 'writing'
              ? 'writing'
              : s.busy === 'stopping'
                ? 'stopping'
                : s.busy === 'preparing'
                  ? 'preparing'
                  : 'loading';
    return [t(('cli.tui.' + name) as 'cli.tui.loading')];
  }
  if (s.error)
    return [
      s.page === 'project'
        ? t('cli.tui.invalid')
        : s.error === 'pages'
          ? t('cli.tui.pages')
          : cliErrorOutput(s.error).summary,
      t(s.stale ? 'cli.tui.stale' : 'cli.tui.retry'),
    ];
  if (s.stale && s.page === 'diagnosis') return [t('cli.tui.stale')];
  if (s.page === 'project' || s.page === 'model')
    return [t(s.page === 'project' ? 'cli.tui.pick' : 'cli.tui.typeModel'), '> ' + s.input + '▏'];
  if (s.page === 'info') return [s.info === 'resize' ? t('cli.tui.resize') : s.info || t('cli.tui.keys')];
  if (s.page === 'receipt') return [t('cli.tui.applied'), s.receipt!];
  if (s.page === 'report') return [t('cli.tui.saved'), s.file!];
  if (s.page === 'review')
    return [
      ...outcomeLines(s.result!),
      ...(s.result?.next ? [t('cli.tui.confirmed'), ...planLines(s.result.next)] : []),
    ];
  const { selection, plan } = s;
  if (!selection) return [];
  const scope = coverage(selection);
  const details = evidence(selection);
  const advice = s.result
    ? [t('cli.tui.reopen') + (s.result.ref ? ' · ' + s.result.ref : '')]
    : selection.archived
      ? [t('cli.tui.readOnly')]
      : plan
        ? [
            ...(plan.kind === 'rule' ? [t('cli.tui.ruleAdvice')] : []),
            ...planLines(plan),
            t('cli.tui.pending'),
          ]
        : [];
  if (s.page === 'advice')
    return [title(selection.issue!, s.project), ...advice, ...(s.diff ? [s.diff] : []), ...details];
  return [scope[0], ...details, ...advice, ...scope.slice(1)];
}

export function screen(s: State, size: Size) {
  const { w, h, inset } = layout(size);
  const disabled = { history: false, run: false, apply: false, max: 0 };
  if (!fits(size)) return { ...disabled, view: <Text color={tone.orange}>{t('cli.tui.resize')}</Text> };
  const editing = s.page === 'project' || s.page === 'model';
  const active = !s.busy && !s.error;
  const home = active && s.page === 'home';
  const diag = active && !s.stale && (s.page === 'diagnosis' || s.page === 'advice');
  const list = active && s.page === 'list';
  const keys: Shortcut[] = [];
  if (s.busy) keys.push(['Esc', t('cli.tui.stop')]);
  else if (home) {
    keys.push(
      ['S', t('cli.tui.static')],
      ['P', t('cli.tui.switch')],
      ['?', t('cli.tui.help')],
      ['Q', t('cli.tui.quit')],
    );
  } else {
    if (diag) {
      if (s.plan && enabled(s.plan))
        keys.push([
          'Y',
          t(
            s.result
              ? 'cli.tui.reopen'
              : s.plan.kind === 'baseline'
                ? 'cli.tui.confirmBaseline'
                : s.plan.kind === 'rule'
                  ? 'cli.tui.ruleKey'
                  : 'cli.tui.run',
          ),
        ]);
      if (s.plan?.kind === 'match') keys.push(['M', t('cli.tui.model')]);
      if (s.page === 'diagnosis' && s.selection?.issue) keys.push(['P', t('cli.tui.review')]);
      if (s.selection?.run.total) keys.push(['L', t('cli.tui.issues')]);
      keys.push(['D', t('cli.tui.report')]);
    }
    if (list)
      keys.push(['↑↓', t('cli.tui.choose')], ['Enter', t('cli.tui.open')], ['D', t('cli.tui.report')]);
    if (active && s.page === 'review' && s.result?.next && enabled(s.result.next))
      keys.push(['Y', t('cli.tui.run')]);
    if (active && s.page === 'review' && s.result?.canApply) keys.push(['A', t('cli.tui.apply')]);
    if (editing && !s.error) keys.push(['Enter', t('cli.tui.choose')]);
    keys.push(['Esc', t('cli.tui.back')]);
    if (!editing) keys.push(['Q', t('cli.tui.home')]);
  }
  const groups = keyRows(keys, w);
  const pad = h >= 21 ? 1 : 0;
  const space = h - 2 - pad - groups.length;
  let content: React.ReactNode;
  let max = 0,
    history = false;
  if (home) {
    const facts = [
      (s.manual ? t('cli.tui.manual') : t('cli.tui.project')) + ' · ' + s.project,
      ...(s.cwd !== s.project ? [t('cli.tui.cwd') + ' · ' + s.cwd] : []),
      t('cli.tui.scope'),
      ...(s.latest ? ['V  ' + t('cli.tui.last', { total: s.latest.total }) + ' ›'] : []),
    ].flatMap((v) => wrap(v, w));
    const room = space - facts.length;
    const compact = w < 41 || room < 9;
    history = !!s.project && !s.project.includes('\n') && clean(s.project) === s.project && room >= 5;
    const nameWidth = w >= 56 ? 16 : 10;
    const menu = [
      [t('cli.tui.diagnose'), t('cli.tui.first')],
      [t('cli.tui.improve'), t('cli.tui.test')],
      [t('cli.tui.records'), t('cli.tui.read')],
    ];
    const height = room >= 16 ? 3 : 1;
    const gap = height === 1 && room >= (compact ? 7 : 10) ? 1 : 0;
    const spare = room - (compact ? 1 : 4) - height * 3 - gap * 2 - 1;
    content = (
      <Box height={space} flexDirection="column" justifyContent="space-evenly">
        <Mark compact={compact} tag={t('cli.tui.tag')} />
        <Menu {...{ menu, w, nameWidth, rowHeight: height, rowGap: gap, spare, selected: s.choice }} />
        <Box flexDirection="column">
          {history ? (
            facts.map((line, i) => (
              <Text key={i} color={i === 0 ? tone.mint : tone.dim}>
                {line}
              </Text>
            ))
          ) : (
            <Text color={tone.orange}>{t('cli.tui.resize')}</Text>
          )}
        </Box>
      </Box>
    );
  } else if (list) {
    const rows = s.selection!.run.issues;
    const start = Math.floor(s.choice / space) * space;
    content = rows.slice(start, start + space).map((item, i) => (
      <Text key={item.id} color={i + start === s.choice ? tone.orange : tone.ink} wrap="truncate-end">
        {i + start === s.choice ? '❯ ' : '  '}
        {start + i + 1} {clean(title(item, s.project))}
      </Text>
    ));
  } else {
    const rows = body(s).flatMap((line) => wrap(line, w));
    const height = space - Number(rows.length > space);
    max = Math.max(0, rows.length - height);
    const offset = editing ? max : Math.min(max, s.offset);
    content = (
      <>
        {rows.slice(offset, offset + height).map((line, i) => (
          <Text
            key={i}
            color={s.error || i + offset === 0 ? tone.orange : i + offset === 1 ? tone.ink : tone.dim}
            bold={i + offset === 1}
            wrap="truncate-end"
          >
            {line || ' '}
          </Text>
        ))}
        {!!max && (
          <Text color={tone.orange}>
            ↑↓ {offset + height}/{rows.length} {offset < max ? t('cli.tui.more') : ''}
          </Text>
        )}
      </>
    );
  }
  const bottom = s.offset >= max;
  const visible = groups.map((row) => row.filter(([key]) => bottom || (key !== 'Y' && key !== 'A')));
  const section = home
    ? ''
    : list
      ? t('cli.tui.issues')
      : s.page === 'project'
        ? t('cli.tui.switch')
        : s.selection
          ? t('cli.tui.diagnose')
          : '';
  return {
    history,
    max,
    run:
      bottom &&
      ((diag && !!s.plan && enabled(s.plan)) ||
        (active && s.page === 'review' && !!s.result?.next && enabled(s.result.next))),
    apply: active && s.page === 'review' && bottom && !!s.result?.canApply,
    view: (
      <Box width={size.columns} height={h} backgroundColor={tone.canvas} paddingX={inset}>
        <Box width={w} paddingTop={pad} flexDirection="column">
          <Box justifyContent="space-between">
            <Text wrap="truncate-end">
              <Text color={tone.mint}>{s.project ? clean(basename(s.project)) + ' ❯ ' : ''}</Text>
              <Text bold color={tone.ink}>
                wombat
              </Text>
              {section && <Text color={tone.dim}> › {section}</Text>}
            </Text>
            {!editing && <Text color={tone.dim}>{s.locale === 'zh' ? 'E English' : 'E 中文'}</Text>}
          </Box>
          <Box height={space} flexDirection="column" overflow="hidden">
            {content}
          </Box>
          <Rule w={w} />
          <Keys groups={visible} primary={diag || s.page === 'review'} />
        </Box>
      </Box>
    ),
  };
}
