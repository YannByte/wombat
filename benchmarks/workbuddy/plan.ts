import {workspacePackages} from '../../scripts/workspace-packages.ts';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { JSON_SCHEMA, load } from 'js-yaml';

export const sha = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export const digest = (value: unknown) => sha(JSON.stringify(value));
export function check(value: unknown, reason: string): asserts value {
  if (!value) throw new Error(reason);
}

export const root = realpathSync(path.resolve(import.meta.dirname, '../..'));
export const home = path.join(homedir(), '.cache/wombat/workbuddy');
const suites = {
  office:{size:50,checksum:'89d4480b483ca2e0555ba96cc7d73c16c78802b17cd822044d5f7f27ab0558bf'},
  code:{size:80,checksum:'f60394e44341f45f66af17ba69efc51ceadc61f17c08aa89e4af35b51f6f34e1'},
  web:{size:70,checksum:'bf4e0258501a7007d547eeb5f3e9cfb7dd648feaaa4f3dbc23dbae87758e0b66'},
};
export type Suite = keyof typeof suites;
export function suiteName(value:string):Suite {
  check(value==='office' || value==='code' || value==='web','Choose office, code or web');
  return value;
}

export function directory(name: string) {
  mkdirSync(name, { recursive: true, mode: 0o700 });
  const resolved = realpathSync(name);
  check(resolved === name && resolved !== root && !resolved.startsWith(root + path.sep), 'Unsafe experiment directory');
  return resolved;
}

export function save(file: string, data: unknown) {
  const temp = file + '.' + randomUUID();
  writeFileSync(temp, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
  renameSync(temp, file);
}

export function read<T>(file: string): T {
  return JSON.parse(readFileSync(file, 'utf8'));
}

export type Task = { id: string; category: string };
export async function withDataset<T>(suite:Suite,fn: (folder: string, tasks: Task[]) => Promise<T>) {
  const dataset='wb-bench-'+suite+'-v1.0';
  const {size,checksum}=suites[suite];
  const archive = path.join(home, dataset + '.tar.gz');
  check(existsSync(archive), 'Download the licensed archive to ' + archive);
  const bytes = readFileSync(archive);
  check(sha(bytes) === checksum, 'Archive SHA-256 mismatch');
  const temp = mkdtempSync(path.join(directory(home), 'data-'));
  try {
    execFileSync('tar', ['-xzf', '-', '-C', temp], { input: bytes, timeout: 30000, maxBuffer: 1024 * 1024 });
    const folder = path.join(temp, dataset);
    const tasks = readdirSync(path.join(folder, 'tasks')).sort().map(id => {
      const meta = readFileSync(path.join(folder, 'tasks', id, 'task.toml'), 'utf8');
      const category = /^category = "([a-z0-9-]+)"$/m.exec(meta)?.[1];
      check(category && /^[\w.-]+$/.test(id), 'Unexpected task metadata');
      return { id, category };
    });
    check(tasks.length === size, 'Incomplete task archive');
    return await fn(folder, tasks);
  } finally { rmSync(temp, { recursive: true, force: true }); }
}

export type Profile = { agent: 'codex'; model: string; effort: string; serviceTier?:'priority' };
export type Options = Record<string, string | undefined>;
function fields(value: unknown, allowed: string[]): Record<string,unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => allowed.includes(key)), 'Expected fields ' + allowed.join(', '));
  return Object.fromEntries(Object.entries(value));
}

function profile(raw: Record<string,unknown>, speed?:string): Profile {
  const { agent, model, effort } = raw;
  check(agent === 'codex', 'Use --agent codex');
  check(typeof model === 'string' && /^[a-zA-Z0-9][\w./-]{0,127}$/.test(model), 'Specify an explicit model ID');
  check(typeof effort === 'string' && ['minimal','low','medium','high','xhigh'].includes(effort), 'Specify a valid explicit reasoning effort');
  check(speed===undefined || speed==='fast','Use --speed fast or omit --speed');
  return { agent, model, effort, ...(speed==='fast' ? {serviceTier:'priority'} : {}) };
}

export function configurations(options: Options) {
  const config = options.config ? fields(load(readFileSync(options.config, 'utf8'), { schema: JSON_SCHEMA }),
    ['executor','improver','judge']) : {};
  const keys = ['agent','model','effort'];
  const base = fields(config.executor ?? {}, keys);
  const role = fields(config.improver ?? {}, keys);
  const mode = options.improver ?? role.agent ?? 'codex';
  check(mode === 'codex' || mode === 'current', 'Use --improver codex or current');
  const model = options['improver-model'] ?? role.model;
  const effort = options['improver-effort'] ?? role.effort;
  check(mode !== 'current' || (model === undefined && effort === undefined), 'Current conversation does not accept a model or effort');
  const improver = mode === 'current' ? {agent:'current' as const} :
    profile({agent:mode,model:model ?? 'gpt-6.1-terra',effort:effort ?? 'high'},options.speed);
  check(fields(config.judge ?? { profile:'workbuddy' }, ['profile']).profile === 'workbuddy', 'Unsupported judge');
  const efforts = options.effort ?? base.effort;
  check(typeof efforts === 'string', 'Specify --effort');
  return [...new Set(efforts.split(','))].map(effort => ({
    executor: profile({ agent:options.agent ?? base.agent, model:options.model ?? base.model, effort },options.speed),
    improver, judge: { profile:'workbuddy', mode:'rule', llm:false },
  }));
}

function order(tasks: Task[], seed: string) {
  return [...tasks].sort((a,b) => sha(seed + ':' + a.id).localeCompare(sha(seed + ':' + b.id)));
}

export function split(tasks: Task[], seed: string) {
  const groups = Object.values(Object.groupBy(order(tasks, seed), t => t.category)).filter(g => g !== undefined);
  const development = groups.flatMap(group => group.slice(0, Math.floor(group.length / 2)));
  const rest = groups.flatMap(group => group.length % 2 ? [group[Math.floor(group.length / 2)]] : []);
  development.push(...order(rest, seed).slice(0, Math.floor(rest.length / 2)));
  const holdout = tasks.filter(t => !development.includes(t));
  const smoke = [...new Set([...groups.map(group => group[0]), ...development])].filter(t => development.includes(t)).slice(0, 3);
  return { development, holdout, smoke };
}

export function revision() {
  const files = ['benchmarks/workbuddy',...workspacePackages.map(name=>name+'/dist')].flatMap(dir => {
    check(existsSync(path.join(root, dir)), 'Run corepack pnpm build first');
    return readdirSync(path.join(root, dir), { recursive:true, withFileTypes:true })
      .filter(f => f.isFile() && !f.name.endsWith('.map'))
      .map(f => path.relative(root, path.join(f.parentPath, f.name)));
  }).sort();
  const commit = execFileSync('git', ['rev-parse','HEAD'], { cwd:root, timeout:5000, maxBuffer:4096 }).toString().trim();
  return { commit, code:digest(files.map(f => [f,sha(readFileSync(path.join(root,f)))])), node:process.version };
}

export type Environment = { image:string; network:string; codex:string } |
  { local:true; platform:string; codex:string; python:string; dependencies:string; pdfTools?:string; globalInstructions:string[] };
export function makePlan(tasks: Task[], roles: ReturnType<typeof configurations>[number], set: string, environment: Environment | null, task?:string, group = 'single-rsi', suite:Suite='office') {
  check(set === 'smoke' || set === 'development' || set === 'holdout', 'Unknown task set');
  const dataset='wb-bench-'+suite+'-v1.0';
  const {checksum}=suites[suite];
  const seed=suite+'-v1-split-1';
  if (suite!=='office') {
    check(set!=='holdout' && (!environment || 'local' in environment),'Code and Web require local development mode');
    check(roles.improver.agent==='codex','Use isolated Codex roles for Code and Web');
  }
  const repair = group === 'multi-rsi';
  check(group === 'single-rsi' || repair || (group === 'first-proposal' && set === 'development' && task),
    'Use single-rsi, multi-rsi or select one development task for first-proposal');
  const partition = split(tasks,seed)[set];
  check(task === undefined || (set === 'development' && partition.some(t=>t.id===task)), 'Choose a development task with --set development');
  const chosen = task === undefined ? partition : partition.filter(t=>t.id===task);
  const orders = (set === 'holdout' ? ['first','second','third'] : ['first']).map(seed => ({
    seed, tasks:order(chosen, seed),
  }));
  const count = chosen.length * orders.length;
  check(set !== 'holdout' || (roles.improver.agent !== 'current' && !(environment && 'local' in environment)), 'Use isolated Docker roles for holdout');
  const judge=suite==='web' ? {profile:'public-static',mode:'static',llm:true,model:roles.improver} : roles.judge;
  return { schema:3, suite, dataset, checksum, seed, set, task, orders, ...roles, judge, environment, revision:revision(),
    initial:null,
    groups:['baseline',group], budget:{ trialMs:120000, runMs:300000, explorationMs:repair ? 900000 : 600000,
      rounds:repair ? 2 : 1, sessions:repair ? 18 : 12, executionAttempts:1, judgeAttempts:2, invalidRoleRetries:1, judgeMs:1800000 },
    estimates:{ pairs:count, maxExecutor:(repair ? 3 : 2)*count, maxImprover:(group === 'first-proposal' ? 2 : repair ? 16 : 10)*count, maxJudge:4*count } };
}
export type Plan = ReturnType<typeof makePlan> & { rescoreOf?:string; graderRevision?:ReturnType<typeof revision> & { dependencies:string } };
export function rescorePlan(plan:Plan,current:Extract<Environment,{local:true}>):Plan {
  const env=plan.environment;
  check(plan.suite!=='web' && env && 'local' in env && plan.set!=='holdout' && !plan.rescoreOf,'Expected an original local development plan');
  check(current.dependencies && digest({...current,dependencies:env.dependencies})===digest(env),'Runtime changed');
  return {...plan,rescoreOf:digest(plan),graderRevision:{...revision(),dependencies:current.dependencies}};
}
