// Example data from Wombat v2.8. No filesystem or model queries.
export const findings = [
  {
    affected: 4,
    tasks: 12,
    title: { zh: '安装脚本漏测了 -h', en: 'Installer -h not tested' },
    tip: {
      zh: '分别运行 --help 和 -h，核对两次输出。',
      en: 'Run --help and -h separately and check both outputs.',
    },
  },
  {
    affected: 6,
    tasks: 28,
    title: { zh: '改完代码后可能漏了类型检查', en: 'Possible type check gap' },
    tip: {
      zh: '查看最后一次改动之后有没有再检查类型。',
      en: 'Look for a type check after the final edit.',
    },
  },
  {
    affected: 3,
    tasks: 16,
    title: { zh: '审查时可能遗漏了调用 API 的代码', en: 'API callers may be missing' },
    tip: {
      zh: '先确认这次审查是否需要检查调用 API 的代码。',
      en: 'Check whether reviewing API callers was in scope.',
    },
  },
  {
    affected: 3,
    tasks: 19,
    title: { zh: '提交说明可能漏了失败的检查', en: 'Possible unreported checks' },
    tip: {
      zh: '对照失败的命令，检查提交说明是否写明了原因。',
      en: 'Compare failed checks with the commit notes.',
    },
  },
  {
    affected: 5,
    tasks: 32,
    title: { zh: '文档示例可能没跑过', en: 'Examples may be untested' },
    tip: {
      zh: '选一个能在本机运行的示例，检查输出是否符合文档说明。',
      en: 'Run a local example and compare its output with the docs.',
    },
  },
  {
    affected: 3,
    tasks: 12,
    title: { zh: '帮助内容可能没核对', en: 'Help text may be unchecked' },
    tip: {
      zh: '比较命令输出和文档里的用法。',
      en: 'Compare the help output with the documented usage.',
    },
  },
  {
    affected: 4,
    tasks: 18,
    title: { zh: '只改标题也做了完整审查', en: 'Full review for title edit' },
    tip: {
      zh: '先看项目是否要求每次改动都做完整审查。',
      en: 'Check whether every edit requires a full review.',
    },
  },
  {
    affected: 3,
    tasks: 21,
    title: { zh: '用户多次提醒保留测试', en: 'Reminders to keep tests' },
    tip: {
      zh: '对比几次提醒，看看哪些改动都需要保留测试。',
      en: 'Look for edits where the same tests should stay in place.',
    },
  },
  {
    affected: 2,
    tasks: 19,
    title: { zh: '提交中包含自动生成的文件', en: 'Generated files committed' },
    tip: {
      zh: '确认这次提交是否需要包含这些文件。',
      en: 'Check whether these files belong in the commit.',
    },
  },
  {
    affected: 3,
    tasks: 22,
    title: { zh: '中英文示例不一致', en: 'EN and ZH examples differ' },
    tip: {
      zh: '对比同一命令的两种语言版本。',
      en: 'Compare the same command in both versions of the docs.',
    },
  },
  {
    affected: 2,
    tasks: 12,
    title: { zh: '重复检查了安装脚本', en: 'Installer checked twice' },
    tip: { zh: '看两次检查之间是否改过脚本。', en: 'Did the installer change between checks?' },
  },
  {
    affected: 2,
    tasks: 16,
    title: { zh: '审查时读取了指定目录以外的文件', en: 'Read beyond target folder' },
    tip: {
      zh: '确认这些文件是否与本次审查有关。',
      en: 'Check whether the review needed files from other directories.',
    },
  },
] as const;
export const projects = ['wombat', 'atlas', 'notes'] as const;
export type Stage = 'home' | 'scanning' | 'diagnosis' | 'checking' | 'checked' | 'files' | 'empty';
export type Overlay = 'projects' | 'last' | 'issues' | 'suggestion' | 'scope' | 'help';
export type State = {
  stage: Stage;
  selected: number;
  project: number;
  panel?: Overlay;
  choice: number;
  step: number;
  hint?: boolean;
};
export const start: State = { stage: 'home', selected: 0, project: 0, choice: 0, step: 0 };
export const scan = [
  { zh: '检查项目指令和 Skill', en: 'Check instructions and skills' },
  { zh: '查看近 7 天已结束的 Codex 任务', en: 'Review 7 days of Codex tasks' },
  { zh: '核对同类任务中的遗漏与反例', en: 'Compare similar tasks for omissions' },
];
export const verification = [
  { zh: '分析任务 08', en: 'Review task 08' },
  { zh: '分析任务 21', en: 'Review task 21' },
  { zh: '起草修改建议', en: 'Draft the edit' },
  { zh: '原版 · 修改帮助示例', en: 'Original · Edit help examples' },
  { zh: '修订版 · 修改帮助示例', en: 'Revised · Edit help examples' },
  { zh: '原版 · 修改安装目录', en: 'Original · Change the install path' },
  { zh: '修订版 · 修改安装目录', en: 'Revised · Change the install path' },
  { zh: '原版 · 仅修改文档', en: 'Original · Edit docs only' },
  { zh: '修订版 · 仅修改文档', en: 'Revised · Edit docs only' },
  { zh: '独立复核原有检查', en: 'Recheck all original requirements' },
];
export const active = (s: State) => s.stage === 'scanning' || s.stage === 'checking';
export function advance(s: State): State {
  const step = s.step + 1;
  if (s.stage === 'scanning' && step === scan.length)
    return { ...s, step: 0, stage: s.project === 0 ? 'diagnosis' : 'empty' };
  if (s.stage === 'checking' && step === verification.length) return { ...s, step: 0, stage: 'checked' };
  return active(s) ? { ...s, step } : s;
}
export function act(s: State, key: string): State {
  const move = key === 'down' ? 1 : key === 'up' ? -1 : 0;
  const dismiss = { ...s, panel: undefined, hint: undefined, choice: 0 };
  const home = { ...start, project: s.project };
  if (s.panel) {
    if (key === 'esc') return dismiss;
    if (s.panel === 'projects' || s.panel === 'issues') {
      const size = s.panel === 'projects' ? projects.length : findings.length;
      if (move) return { ...s, choice: (s.choice + move + size) % size };
      if (key === 'enter' && s.panel === 'projects') return { ...start, project: s.choice };
      if (key === 'enter' && s.choice === 0) return dismiss;
    }
    if (s.panel === 'suggestion' && key === 'y') return { ...dismiss, stage: 'checking', step: 0 };
    if (key === 'enter' && s.panel !== 'issues') return dismiss;
    return s;
  }
  if (active(s))
    return key === 'esc'
      ? s.stage === 'scanning'
        ? home
        : { ...dismiss, stage: 'diagnosis', step: 0 }
      : s;
  if (key === '?') return { ...dismiss, panel: 'help' };
  if (s.stage === 'home') {
    if (move) return { ...dismiss, selected: (s.selected + move + 3) % 3 };
    if (key === 's') return { ...dismiss, stage: 'files' };
    if (key === 'p') return { ...dismiss, panel: 'projects', choice: s.project };
    if (key === 'v' && !s.project) return { ...dismiss, panel: 'last' };
    const selected = key === 'enter' ? s.selected : /^[123]$/.test(key) ? Number(key) - 1 : -1;
    if (selected === 0) return { ...home, stage: 'scanning' };
    if (selected > 0) return { ...dismiss, selected, hint: true };
  }
  if (key === 'esc') return s.stage === 'checked' ? { ...dismiss, stage: 'diagnosis' } : home;
  if (s.stage === 'diagnosis') {
    if (key === 'y') return { ...dismiss, stage: 'checking', step: 0 };
    if (key === 'p') return { ...dismiss, panel: 'suggestion' };
    if (key === 'l') return { ...dismiss, panel: 'issues' };
    if (key === 'enter' || key === 'right') return { ...dismiss, panel: 'scope' };
  }
  if (s.stage === 'files' && key === '1') return { ...home, stage: 'scanning' };
  if (s.stage === 'empty' && key === 'p') return { ...dismiss, panel: 'projects', choice: s.project };
  return dismiss;
}
