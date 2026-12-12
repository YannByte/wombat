import assert from 'node:assert/strict';
import test from 'node:test';
import type { ReviewReportModel } from '@wombat/engine';
import { locale } from '@wombat/protocol/locale';
import { renderReport } from '../src/report-html.js';

const baseModel = (): ReviewReportModel => ({
  subject: 'task',
  title: 'AGENTS.md',
  createdAt: '2026-12-12T10:00:00.000Z',
  scope: 'codex · gpt-5.4 · workspace',
  passed: 1,
  total: 2,
  truncated: false,
  usage: {
    baseline: { status: 'observed', input: 800, output: 200, total: 1000 },
    candidate: { status: 'observed', input: 600, output: 150, total: 750 },
    execution: { status: 'observed', input: 1400, output: 350, total: 1750 },
    overhead: { status: 'observed', input: 300, output: 100 },
  },
  cards: [
    {
      title: 'preserve · body',
      status: 'regressed',
      sides: [
        { label: 'baseline', body: 'Monthly figures', quotes: ['Monthly figures'] },
        { label: 'candidate', body: 'Short <script>x()</script>', quotes: ['Short'] },
      ],
      evidence: '{"ok":false}',
    },
    {
      title: 'AGENTS.md',
      status: 'proposed',
      diff: '--- a/AGENTS.md\n+++ b/AGENTS.md\n@@ -1 +1 @@\n-old\n+new',
      evidence: '{"revision":"abc"}',
      approval: '{"method":"harness"}',
    },
  ],
});

test('renderReport renders semantic verdict, pinned diff drawer, token fallback and escapes HTML without URLs', () => {
  const previous = locale.getLocale();
  try {
    locale.setLocale('zh');
    const html = renderReport(baseModel());
    assert.match(html, /<html lang="zh">/);
    assert.match(html, /class="verdict bad"/);
    assert.match(html, /stroke="var\(--warn\)"/);
    assert.match(html, /class="diff-drawer"/);
    assert.match(html, /<span class="meta">--- a\/AGENTS\.md<\/span>/);
    assert.match(html, /<span class="meta">\+\+\+ b\/AGENTS\.md<\/span>/);
    assert.match(html, /<span class="meta">@@ -1 \+1 @@<\/span>/);
    assert.match(html, /<span class="minus">-old<\/span>/);
    assert.match(html, /<span class="plus">\+new<\/span>/);
    assert.match(html, /1,000/);
    assert.match(html, /750/);
    assert.match(html, /-250/);
    assert.match(html, /-25%/);
    assert.match(html, /<strong>—<\/strong>[\s\S]*输入 300 · 输出 100/);
    assert.match(html, /id="reset"/);
    assert.ok(html.includes('&lt;script&gt;x()&lt;/script&gt;'));
    assert.doesNotMatch(html, /<script>x\(\)|https?:\/\//);
  } finally {
    locale.setLocale(previous);
  }
});

test('renderReport renders exploration lineage with baseline root and gate banner in English', () => {
  const previous = locale.getLocale();
  try {
    locale.setLocale('en');
    const html = renderReport({
      subject: 'exploration',
      gateId: 'gate-1234',
      title: 'ready',
      createdAt: '2026-12-12T10:00:00.000Z',
      scope: 'codex · gpt-5.4 · workspace',
      passed: 1,
      total: 1,
      truncated: false,
      cards: [
        {
          revision: 'rev1',
          parents: [],
          round: 1,
          title: '1 → invariant with a very long branch title',
          status: 'recommended',
          diff: '+line',
          evidence: '{}',
        },
        {
          revision: 'rev2',
          parents: ['rev1'],
          round: 2,
          title: '2 → domain-specific',
          status: 'regressed',
          diff: '+other',
          evidence: '{}',
        },
      ],
    });
    assert.match(html, /<html lang="en">/);
    assert.match(html, /class="verdict gate"/);
    assert.ok(html.includes('/approve gate-1234'));
    assert.match(html, /marker id="arrow"/);
    assert.match(html, /class="root".*Baseline/s);
    assert.match(html, /e\.key===' '/);
    assert.doesNotMatch(html, /https?:\/\//);
  } finally {
    locale.setLocale(previous);
  }
});
