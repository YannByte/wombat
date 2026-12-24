import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stripVTControlCharacters as plain } from 'node:util';
import React from 'react';
import { renderToString } from 'ink';
import { render } from 'ink-testing-library';
import stringWidth from 'string-width';
import { readLanguageArgs } from '../src/language-args.ts';
import { Screen } from './pages.tsx';
import { act, advance, findings, scan, start, verification, type State } from './demo.ts';

const run = (s: State, n: number) => Array.from({ length: n }).reduce<State>((prev) => advance(prev), s);
const result = run(act(start, '1'), scan.length);

test('home, diagnosis and suggestion keep the important decisions visible', () => {
  const cases: [State, string[]][] = [
    [start, ['诊断', '改进', '记录', 'Codex 任务', '提交说明', 'V 看结果', 'Q 退出']],
    [
      result,
      [
        '优先建议',
        '近 7 天 · 安装脚本',
        '4 次漏测了 -h',
        '任务 08',
        '任务 21',
        'scripts/AGENTS.md',
        '最多新开 10 个会话',
        '模拟不消耗额度',
        '[Y]',
        '[P]',
        '[L]',
        '[D]',
        'Esc',
      ],
    ],
    [act(result, 'p'), ['尚未验证', '0 个新会话', '--help', '-h', '最多新开 10 个会话', 'Esc']],
  ];
  for (const [columns, rows] of [
    [41, 16],
    [48, 18],
    [60, 20],
    [61, 18],
    [67, 18],
    [68, 18],
    [64, 19],
    [72, 21],
    [80, 24],
    [94, 26],
    [120, 40],
  ]) {
    for (const [s, terms] of cases) {
      const frame = plain(renderToString(<Screen s={s} columns={columns} rows={rows} />, { columns }));
      const lines = frame.split('\n');
      assert.ok(lines.length < rows);
      assert.ok(lines.every((x) => stringWidth(x) <= columns));
      for (const term of terms)
        assert.ok(frame.includes(term), columns + 'x' + rows + ' missing ' + term);
    }
  }
});

function linesAt(s: State, columns: number, rows: number, locale: 'zh' | 'en' = 'zh') {
  return plain(
    renderToString(<Screen locale={locale} s={s} columns={columns} rows={rows} />, { columns }),
  )
    .split('\n')
    .map((l) => l.trimEnd());
}

test('full-size terminal layout stays left aligned with fixed artwork, rows and shortcuts', () => {
  for (const s of [start, result]) {
    const reference = linesAt(s, 96, 28);
    const visible = (lines: string[]) => lines.slice(0, lines.findLastIndex(Boolean) + 1);
    for (const [width, height] of [
      [96, 40],
      [140, 40],
      [200, 58],
    ]) {
      assert.deepEqual(visible(linesAt(s, width, height)), visible(reference));
    }
    assert.ok(reference[1].startsWith('    ~/Projects/wombat'));
    if (s === start) {
      const mono = process.env.NO_COLOR !== undefined || process.stdout.getColorDepth?.() === 1;
      assert.match(reference[3], mono ? /Wombat/ : /█/);
      assert.deepEqual(
        ['找到最值得解决的问题', '对比改动前后的表现', '查看效果，复查或撤销'].map(
          (label) => reference.findIndex((l) => l.includes(label)) + 1,
        ),
        mono ? [8, 11, 14] : [11, 14, 17],
      );
      assert.match(reference[mono ? 21 : 24], /Q 退出/);
    } else {
      const chart = reference[9].trim().split(/  +/)[0];
      assert.equal(chart, Array(8).fill('███').concat(Array(4).fill('╱╱╱')).join(' '));
      assert.match(reference[22], /Esc 返回首页/);
    }
  }
});

test('short terminals keep the decision and scope on distinct rows', () => {
  for (const width of [41, 48, 55, 60, 61, 62, 63, 64, 68, 72, 80, 94]) {
    for (const height of [16, 17, 18, 19, 20, 21, 22, 23, 24]) {
      const home = linesAt(start, width, height);
      const resultLines = linesAt(result, width, height);
      const checkOrder = (lines: string[], labels: string[]) => {
        let previous = -1;
        for (const label of labels) {
          const row = lines.findIndex((l) => l.includes(label));
          assert.ok(row > previous && row < height - 1, width + '×' + height + ' ' + label);
          previous = row;
        }
      };
      checkOrder(home, [
        '找到最值得解决的问题',
        '对比改动前后的表现',
        '查看效果，复查或撤销',
        'Codex 任务',
        'V 看结果',
        'Q 退出',
      ]);
      checkOrder(resultLines, [
        '已分析',
        '优先建议',
        '4 次漏测了 -h',
        '╱',
        '8 次',
        '任务 08 · 漏测',
        '任务 21 · 完整',
        'scripts/AGENTS.md',
        '08、21',
        ...(width < 63 ? ['相关指令'] : []),
        '最多新开 10 个会话',
        '[Y]',
      ]);
    }
  }
});

test('resizing below the minimum and back retains the diagnosis', () => {
  const show = (columns: number, rows: number) => <Screen s={result} columns={columns} rows={rows} />;
  const screen = render(show(80, 24));
  try {
    assert.match(screen.lastFrame() ?? '', /优先建议/);
    screen.rerender(show(38, 12));
    assert.match(screen.lastFrame() ?? '', /请放大终端/);
    screen.rerender(show(60, 20));
    assert.match(screen.lastFrame() ?? '', /4 次漏测了 -h/);
  } finally {
    screen.unmount();
    screen.cleanup();
  }
});

test('viewing the suggestion never starts the simulated comparison', () => {
  assert.equal(act(start, 'enter').stage, 'scanning');
  assert.equal(act(act(start, '1'), 'esc').stage, 'home');
  const suggestion = act(result, 'p');
  assert.equal(advance(suggestion), suggestion);
  assert.equal(act(suggestion, 'esc').stage, 'diagnosis');
  const checking = act(suggestion, 'y');
  assert.equal(checking.stage, 'checking');
  assert.equal(act(checking, 'esc').stage, 'diagnosis');
  assert.equal(verification.length, 10);
  const checked = run(checking, verification.length);
  assert.equal(checked.stage, 'checked');
  assert.equal(act(checked, 'esc').stage, 'diagnosis');
  assert.equal(act(result, 'esc').stage, 'home');
});

test('project, last result, file-only and issue navigation stay local', () => {
  assert.equal(act(start, 's').stage, 'files');
  assert.equal(act(start, 'v').panel, 'last');
  assert.equal(act(act(start, 'down'), 'enter').stage, 'home');
  const other = act(act(act(start, 'p'), 'down'), 'enter');
  assert.equal(run(act(other, '1'), scan.length).stage, 'empty');
  const last = act(act(result, 'l'), 'up');
  assert.equal(last.choice, findings.length - 1);
  assert.equal(act(last, 'down').choice, 0);
  assert.equal(act(last, 'esc').panel, undefined);
});

test('English keeps the scope, evidence, session limit and actions visible', () => {
  const checks: [State, string[]][] = [
    [
      start,
      [
        'Help your agent work better',
        'Diagnose',
        'Improve',
        'History',
        'Codex tasks',
        'V Results',
        'Q Quit',
      ],
    ],
    [
      result,
      [
        '38 skipped',
        'Top finding',
        '4 of 12',
        '╱',
        '4 missed -h',
        '08 · Missed -h',
        '21 · Both flags',
        'scripts/AGENTS.md',
        'Codex / GPT-5.4',
        'Up to 10 sessions',
        '[Y] Draft and test',
      ],
    ],
    [
      act(result, 'p'),
      [
        'Untested',
        '--help',
        'scripts/AGENTS.md',
        'exit codes',
        'Up to 10 sessions',
        '[Y] Draft and test',
      ],
    ],
  ];
  for (const columns of [41, 42, 48, 55, 60, 63, 68, 72, 80, 94, 96, 140])
    for (const rows of [16, 18, 21, 24, 28]) {
      for (const [s, terms] of checks) {
        const lines = linesAt(s, columns, rows, 'en');
        const frame = lines.join('\n');
        let last = -1;
        for (const term of terms) {
          const index = lines.findIndex((l) => l.includes(term));
          assert.ok(index > last && index < rows - 1, columns + '×' + rows + ' ' + term + '\n' + frame);
          last = index;
        }
        assert.ok(lines.every((l) => stringWidth(l) <= columns));
        if (s === start) assert.match(frame, /Commit messages/);
        else assert.match(frame, /(?:Draft and test · |\[?Y\]? )Up to 10 sessions/);
        if (s === result)
          for (const term of ['[P] Preview edit', '[L] Findings', '[D]', 'Esc', 'credits'])
            assert.ok(frame.includes(term), term);
      }
    }
});
test('English covers all panels, findings, progress and recovery paths', () => {
  const checking = act(result, 'y');
  const states = [
    act(start, '2'),
    act(start, '?'),
    act(start, 's'),
    act(start, 'v'),
    act(start, 'p'),
    act(result, 'enter'),
    act(result, 'p'),
    ...findings.map((_, choice) => ({ ...act(result, 'l'), choice })),
    ...scan.map((_, step) => run(act(start, '1'), step)),
    ...verification.map((_, step) => run(checking, step)),
    run(checking, verification.length),
    ...[1, 2].map((project) => run(act({ ...start, project }, '1'), scan.length)),
  ];
  for (const s of states)
    for (const columns of [41, 96]) {
      const frame = linesAt(s, columns, 16, 'en').join('\n');
      assert.match(frame, /E 中文/);
      assert.doesNotMatch(frame.replace('E 中文', ''), /\p{Script=Han}/u);
      if (s.panel === 'issues') assert.ok(frame.includes(findings[s.choice].title.en));
      if (s.stage === 'checking') assert.ok(frame.includes(verification[s.step].en));
      if (s.stage === 'scanning') assert.ok(frame.includes(scan[s.step].en));
    }
  assert.match(linesAt(result, 38, 12, 'en')[0], /Resize to/);
});

test('preview language selection works without a runtime build', () => {
  const read = (args: string[]) =>
    readLanguageArgs(args, { LANG: 'en_US.UTF-8' }, (locale) => new Error(locale));
  assert.equal(read([]).locale, 'en');
  assert.deepEqual(read(['--lang', 'zh', '--help']), { locale: 'zh', argv: ['--help'] });
  assert.throws(() => read(['--lang=zh', '--lang=en']), /^Error: zh$/);
});
