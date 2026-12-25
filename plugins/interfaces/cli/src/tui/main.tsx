import React, { useEffect, useRef, useState } from 'react';
import { setImmediate as yieldFrame } from 'node:timers/promises';
import { resolve } from 'node:path';
import { render, useInput, useWindowSize, useApp, usePaste } from 'ink';
import type { Locale } from '../language.js';
import { inLanguage } from '../copy/index.js';
import { withTerminal } from '../session.js';
import type { Terminal, Query } from '../ports.js';
import { fits } from './design.js';
import { screen, clean, type State } from './screen.js';
import { diagnosis, selectIssue, snapshot, allIssues, type Selection } from './diagnosis.js';
import { stopped, apply, prepare, modelPlan, verify } from './verification.js';

function home(io: Terminal, locale: Locale, selection?: string): State {
  const cwd = process.cwd();
  const base = { cwd, locale, choice: 0, input: '', offset: 0 };
  try {
    const project = io.operations.home?.(cwd, selection);
    if (project) return { ...base, ...project, page: 'home', manual: !!selection };
  } catch (error) {
    return { ...base, page: 'project', error };
  }
  return { ...base, page: 'project' };
}

export function App({ io, initial }: { io: Terminal; initial: Locale }) {
  const { exit } = useApp();
  const size = useWindowSize();
  const { operations: ops } = io;
  const [s, set] = useState(() => home(io, initial));
  const [ready, start] = useState(false);
  const job = useRef<AbortController | undefined>(undefined);
  const scope = <T,>(fn: () => T) => withTerminal(io, () => inLanguage(s.locale, fn));
  const frame = scope(() => screen(s, size));
  const editing = s.page === 'project' || s.page === 'model';
  const update = (patch: Partial<State>) => set((prev) => ({ ...prev, ...patch }));
  const open = (page: State['page'], patch: Partial<State> = {}) =>
    update({ page, offset: 0, input: '', error: undefined, ...patch });
  const reset = () => set(home(io, s.locale, s.manual ? s.project : undefined));
  const project = s.project!;
  const selected = s.selection;
  const position = (selection: Selection) =>
    Math.max(
      0,
      selection.run.issues.findIndex((i) => i.id === selection.issue?.id),
    );
  function run(phase: string, task: (q: Query & { signal: AbortSignal }) => Promise<Partial<State>>) {
    if (job.current || io.signal.aborted) return;
    const controller = new AbortController();
    job.current = controller;
    const signal = AbortSignal.any([controller.signal, io.signal]);
    update({ busy: phase, error: undefined, offset: 0 });
    const progress = (message: string) => {
      if (signal.aborted || message.startsWith('session ')) return;
      const busy = message.startsWith('execute ')
        ? 'candidate'
        : message.startsWith('case ')
          ? 'testing'
          : message === 'proposal' || message === 'proposer'
            ? 'drafting'
            : message;
      update({ busy });
    };
    void scope(async () => {
      try {
        await yieldFrame();
        signal.throwIfAborted();
        const patch = await task({ signal, progress });
        if (!signal.aborted || patch.receipt || patch.result?.stopped)
          update({ ...patch, busy: undefined, offset: 0, input: '' });
        else update({ busy: undefined });
      } catch (error) {
        update({
          busy: undefined,
          error: signal.aborted ? undefined : error,
          ...(phase === 'writing' ||
          (phase === 'testing' &&
            error instanceof Error &&
            'code' in error &&
            ['CHECK_CONFLICT', 'CHANGE_CONFLICT', 'CASE_STALE'].includes(String(error.code)))
            ? { stale: true, plan: undefined, result: undefined, page: 'diagnosis' }
            : {}),
        });
      } finally {
        job.current = undefined;
        if (io.signal.aborted) exit();
      }
    });
  }
  async function result(selection: Selection, signal: AbortSignal): Promise<Partial<State>> {
    const latest = { id: selection.run.diagnosisId, total: selection.run.total };
    const patch = {
      page: 'diagnosis' as const,
      selection,
      choice: position(selection),
      latest,
      diff: undefined,
      result: undefined,
      plan: undefined,
    };
    if (!selection.issue || selection.archived) return patch;
    try {
      return { ...patch, plan: await prepare(selection, project, signal) };
    } catch (error) {
      signal.throwIfAborted();
      return { ...patch, error };
    }
  }
  function startPlan(plan: NonNullable<State['plan']>) {
    run('testing', async (q) => {
      try {
        const result = await verify(project, plan, q.signal, selected!, q.progress);
        return { page: 'review', plan, result };
      } catch (error) {
        const result = q.signal.aborted && (await stopped(project, plan));
        if (!result) throw error;
        return { page: 'review', plan, result };
      }
    });
  }
  const choose = (n: number) =>
    run('loading', async (q) => {
      const item = await selectIssue(ops, project, selected!, selected!.run.issues[n].id, q);
      return result(item, q.signal);
    });
  const append = (input: string) => {
    if (editing && !s.error && !job.current && clean(input) === input && !input.includes('\n'))
      set((prev) => ({ ...prev, input: (prev.input + input).slice(0, 4096) }));
  };
  usePaste(append);
  useInput((input, key) => {
    const interrupt = key.ctrl && input === 'c';
    if (job.current || s.busy) {
      if (job.current && (key.escape || interrupt)) {
        job.current?.abort();
        update({ busy: 'stopping' });
      }
      return;
    }
    if (interrupt) {
      exit();
      return;
    }
    if (!ready || key.ctrl || (key.meta && !key.escape)) return;
    const k = input.toLowerCase();
    if (s.error) {
      if (key.escape) update({ error: undefined });
      return;
    }
    if (key.escape) {
      if (s.page === 'home' || (s.page === 'project' && !s.project)) {
        exit();
        return;
      }
      if (s.page === 'report' && s.fromList) open('list');
      else if (s.page === 'info') open(selected ? 'diagnosis' : 'home');
      else if (s.page === 'project') open('home');
      else if (s.page === 'diagnosis' || s.page === 'receipt') reset();
      else open('diagnosis', { choice: position(selected!) });
      return;
    }
    if (editing) {
      if (!fits(size)) return;
      if (key.return) {
        if (!s.input.trim()) return;
        if (s.page === 'project') set(home(io, s.locale, resolve(s.cwd, s.input)));
        else if (s.plan?.kind === 'match') {
          const match = s.plan;
          run('preparing', async ({ signal }) => ({
            page: 'diagnosis',
            plan: await modelPlan(project, selected!, match, s.input.trim(), signal),
          }));
        }
      } else if (key.backspace || key.delete) update({ input: Array.from(s.input).slice(0, -1).join('') });
      else append(input);
      return;
    }
    if (k === 'q') {
      if (s.page === 'home') exit();
      else reset();
      return;
    }
    if (!fits(size)) return;
    if (k === 'e') {
      update({ locale: s.locale === 'zh' ? 'en' : 'zh', offset: 0 });
      return;
    }
    if (k === '?' && s.page === 'home') {
      open('info', { info: undefined });
      return;
    }
    if (key.upArrow || key.downArrow) {
      const delta = key.upArrow ? -1 : 1;
      if (s.page === 'list' || s.page === 'home') {
        const len = s.page === 'home' ? 3 : selected!.run.issues.length;
        update({ choice: (s.choice + delta + len) % len });
      } else update({ offset: Math.max(0, Math.min(frame.max, s.offset + delta)) });
      return;
    }
    if (s.page === 'home') {
      if (k === 'p') {
        open('project');
        return;
      }
      const number = key.return ? s.choice + 1 : Number(k);
      if (number === 1 && !frame.history) {
        open('info', { info: 'resize' });
        return;
      }
      if (number === 2 || number === 3) {
        open('info', { info: number === 2 ? 'wombat improve --help' : 'wombat report --help' });
        return;
      }
      const mode =
        k === 's'
          ? 'files'
          : k === 'v' && s.latest
            ? s.latest
            : number === 1 && frame.history
              ? 'history'
              : undefined;
      if (mode)
        run(typeof mode === 'object' ? 'loading' : 'diagnosis.files', async (q) =>
          result(await diagnosis(ops, project, s.cwd, q, mode), q.signal),
        );
      return;
    }
    if (!selected || s.stale) return;
    if (s.page === 'list') {
      const n = key.return ? s.choice : Number(k) - 1;
      if (Number.isInteger(n) && selected.run.issues[n]) {
        choose(n);
        return;
      }
    }
    if (k === 'y' && frame.run && s.page === 'review' && s.result?.next) {
      startPlan(s.result.next);
      return;
    }
    if (s.page === 'review' && frame.apply && k === 'a') {
      run('writing', async (q) => ({
        page: 'receipt',
        receipt: await apply(io, project, s.result!, q.signal),
      }));
      return;
    }
    if (!['diagnosis', 'advice', 'list'].includes(s.page)) return;
    if (k === 'd') {
      run('loading', async (q) => {
        const complete = await allIssues(ops, project, selected, q).catch(() => {
          throw 'pages';
        });
        const selection =
          s.page === 'list'
            ? await selectIssue(ops, project, complete, complete.run.issues[s.choice].id, q)
            : complete;
        return {
          fromList: s.page === 'list',
          page: 'report',
          file: snapshot(ops, project, selection),
        };
      });
      return;
    }
    if (s.page === 'list') return;
    if (k === 'l' && selected.run.total) {
      run('loading', async (q) => {
        const selection = await allIssues(ops, project, selected, q);
        return { page: 'list', selection, choice: position(selection) };
      });
    } else if (k === 'p' && selected.issue) {
      if (s.plan?.kind === 'rule' && ops.previewRepair && !s.diff) {
        const { finding } = s.plan;
        run('preparing', async (q) => ({
          page: 'advice',
          diff: await ops.previewRepair!({ project, ...finding }, q.signal),
        }));
      } else open('advice');
    } else if (k === 'm' && s.plan?.kind === 'match') open('model');
    else if (k === 'y' && frame.run && s.plan) {
      if (s.result) {
        open('review');
        return;
      }
      startPlan(s.plan);
    }
  });
  useEffect(() => {
    const stop = () => {
      if (!job.current) exit();
    };
    io.signal.addEventListener('abort', stop);
    if (io.signal.aborted) stop();
    start(true);
    return () => {
      io.signal.removeEventListener('abort', stop);
      job.current?.abort();
    };
  }, [io, exit]);
  return ready ? frame.view : null;
}

export async function interactive(io: Terminal, locale: Locale) {
  const { stdin, stdout, stderr } = io;
  const app = render(<App io={io} initial={locale} />, {
    stdin,
    stdout,
    stderr,
    alternateScreen: true,
    interactive: true,
    exitOnCtrlC: false,
  });
  await app.waitUntilExit();
  return io.signal.aborted ? 130 : 0;
}
