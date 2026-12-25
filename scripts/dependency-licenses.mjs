import { toolCommand } from './run-tool.ts';
// Local metadata only: no installs, dependency upgrades, or network requests.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const hash = data => createHash('sha256').update(data).digest('hex');
const read = file => readFileSync(file, 'utf8');
function run(program, args) {
  const result = spawnSync(...toolCommand(program, args), { cwd: root, encoding: 'utf8', timeout: 60000, maxBuffer: 32 * 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error(`${program} metadata failed: ${result.error?.message || result.stderr.trim()}`);
  return JSON.parse(result.stdout);
}
function textFiles(folder) {
  return readdirSync(folder, { withFileTypes: true })
    .filter(entry => entry.isFile() && /^(LICENSE|LICENCE|COPYING|NOTICE|COPYRIGHT|AUTHORS|PATENTS)(?:$|[._-])/i.test(entry.name))
    .map(entry => path.join(folder, entry.name)).sort();
}
function texts(files, selected) {
  // For dual-licensed packages use the offered MIT alternative, retaining additional notices.
  if (selected.startsWith('MIT') && files.some(file => /LICENSE[-_]MIT$/i.test(file))) {
    files = files.filter(file => !/LICENSE[-_]APACHE$/i.test(file));
  }
  if (!files.length) throw new Error('Dependency license text is missing');
  return files.map(file => ({ name: path.basename(file), sha256: hash(readFileSync(file)), text: read(file).trimEnd() }));
}

if (check) {
  const recorded = JSON.parse(read(path.join(root, 'docs/dependency-licenses.json'))).generationPlatform;
  if (recorded && (recorded.os !== process.platform || recorded.arch !== process.arch)) {
    throw new Error(`Inventory was generated for ${recorded.os}/${recorded.arch}; review target-platform optional packages separately before regeneration`);
  }
}
const runtimeKeys = new Set();
const installed = new Map();
const absentOptional = new Map();
// Recursive listing includes the workspace root and every importer. Without a
// workspace file pnpm recursively discovers unrelated package folders and emits
// separate JSON documents, so retain the single-project form in that case.
const workspaceArgs = existsSync(path.join(root, 'pnpm-workspace.yaml')) ? ['--recursive'] : [];
const projects = run('corepack', ['pnpm', 'list', ...workspaceArgs, '--depth', '-1', '--json']);
const privateWorkspacePaths = new Set(projects.filter(project => project.private).map(project => realpathSync(project.path)));
function visit(value, runtime, optionalNames = new Set()) {
  if (Array.isArray(value)) return value.forEach(item => visit(item, runtime));
  for (const group of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    for (const [name, dependency] of Object.entries(value[group] || {})) {
      const folder = path.resolve(dependency.path);
      const manifest = path.join(folder, 'package.json');
      if (!existsSync(manifest)) {
        if (group !== 'optionalDependencies' && !optionalNames.has(name)) throw new Error(`Required dependency missing: ${name}`);
        absentOptional.set(`${name}@${dependency.version}`, { name, version: dependency.version });
      } else {
        const metadata = JSON.parse(read(manifest));
        const key = `${metadata.name}@${metadata.version}`;
        // First-party workspace packages are traversed, but are not third-party
        // dependencies. Identify them by their resolved directory, not a name
        // prefix that could accidentally hide an external package.
        if (!privateWorkspacePaths.has(realpathSync(folder))) {
          if (runtime) runtimeKeys.add(key);
          if (!installed.has(key)) installed.set(key, { folder, metadata });
        }
      }
      const parent = existsSync(manifest) ? JSON.parse(read(manifest)) : {};
      visit(dependency, runtime, new Set(Object.keys(parent.optionalDependencies || {})));
    }
  }
}
visit(run('corepack', ['pnpm', 'list', ...workspaceArgs, '--prod', '--depth', 'Infinity', '--json']), true);
visit(run('corepack', ['pnpm', 'list', ...workspaceArgs, '--depth', 'Infinity', '--json']), false);
const binaryParents = {
  '@esbuild/': 'esbuild',
  '@rollup/rollup-': 'rollup',
  '@rolldown/binding-': 'rolldown',
};
const nodeEntries = [];
const nodeSections = [];
for (const [key, { folder, metadata }] of [...installed].sort(([a], [b]) => a.localeCompare(b))) {
  let files = textFiles(folder);
  let licenseSource = 'installed package';
  // The npm tarball omits the license. Pin the notice to this release's gitHead.
  if (!files.length && key === 'cordis@4.0.0-rc.15' && metadata.license === 'MIT') {
    files = [path.join(root, 'licenses/cordis-4.0.0-rc.15.txt')];
    licenseSource = 'https://github.com/cordiverse/cordis/blob/09f7b8f857b75aab7034398b69d943f46e61eba5/LICENSE';
  }
  // The headless distribution omits the MIT notice in the tagged source.
  if (!files.length && key === '@xterm/headless@6.0.0' && metadata.license === 'MIT') {
    files = [path.join(root, 'licenses/xterm-headless-6.0.0.txt')];
    licenseSource = 'https://github.com/xtermjs/xterm.js/blob/6.0.0/LICENSE';
  }
  // Yoga publishes the layout bindings without the root license.
  if (!files.length && key === 'yoga-layout@3.2.1' && metadata.license === 'MIT') {
    files = [path.join(root, 'licenses/yoga-layout-3.2.1.txt')];
    licenseSource = 'https://github.com/facebook/yoga/blob/v3.2.1/LICENSE';
  }
  if (!files.length) {
    const parentName = Object.entries(binaryParents).find(([prefix]) => metadata.name.startsWith(prefix))?.[1];
    const parent = [...installed.values()].find(item => item.metadata.name === parentName && item.metadata.version === metadata.version);
    if (!parent) throw new Error(`No license attribution for binary package ${key}`);
    files = textFiles(parent.folder);
    licenseSource = `same-version ${parentName} package`;
  }
  if (typeof metadata.license !== 'string') throw new Error(`License needs review: ${key}`);
  const licenseTexts = texts(files, metadata.license);
  nodeEntries.push({ name: metadata.name, version: metadata.version, license: metadata.license, role: runtimeKeys.has(key) ? 'runtime' : 'development', licenseSource, files: licenseTexts.map(({ text, ...item }) => item) });
  nodeSections.push(`## ${key}\nDeclared license: ${metadata.license}\nNotice source: ${licenseSource}\n\n` + licenseTexts.map(item => `### ${item.name}\n\n${item.text}\n`).join('\n'));
}

const inventory = {
  inventoryVersion: 1,
  generationPlatform: { os: process.platform, arch: process.arch },
  scope: 'Installed Node dependencies across all workspace importers, including development dependencies. First-party packages are excluded. Optional Node binaries absent on this host are listed separately.',
  lockfiles: { 'pnpm-lock.yaml': hash(readFileSync(path.join(root, 'pnpm-lock.yaml'))) },
  node: nodeEntries,
  uninstalledOptionalNodePackages: [...absentOptional.values()].sort((a, b) => `${a.name}@${a.version}`.localeCompare(`${b.name}@${b.version}`)),
};
const summary = `# Third-party notices\n\nWombat's original code is licensed under [MIT](../LICENSE). Third-party components retain their original licenses; the root license does not relicense them.\n\n- Node dependency notices: [license texts](node-dependencies.txt).\n- [Harness² role prompts](https://github.com/google-research/harness2/blob/6868817518876de8fd170c6a8354daca273b6191/harness2/core/prompts.py), [context](https://github.com/google-research/harness2/blob/6868817518876de8fd170c6a8354daca273b6191/harness2/core/context.py), [prompt fields](https://github.com/google-research/harness2/blob/6868817518876de8fd170c6a8354daca273b6191/harness2/core/spec.py) and [domain guidance](https://github.com/google-research/harness2/blob/6868817518876de8fd170c6a8354daca273b6191/harness2/benchmarks/workbuddy.py), Copyright 2026 Google LLC, adapted for Wombat under Apache License 2.0. The TypeScript entry in the linked license texts includes the Apache License 2.0 terms.\n- Versions, declared licenses, and notice hashes: [inventory](../docs/dependency-licenses.json).\n- GitHub Release archives also include the exact Node.js 26.4.0 distribution license as \`lib/licenses/node-runtime.txt\`; each platform export hashes that file together with the bundled runtime binary.\n\nThe inventory covers ${nodeEntries.length} installed Node packages (${nodeEntries.filter(item => item.role === 'runtime').length} runtime). Node optional platform packages not installed here are recorded as unverified; their presence is not a platform support claim. Development dependencies are included conservatively.\n\nBinary Node packages without their own license text retain the same-version upstream package notice.\n\nDependency updates require a license review and regeneration. Run \`corepack pnpm licenses:generate\`, then \`corepack pnpm licenses:check\`. Both read local metadata only; an incomplete dependency cache fails explicitly. No dependency installation, upgrade, or network download is performed by these commands.\n\nThis inventory records source declarations and notices, not a legal warranty or verification of all platform binaries.\n`;
const harnessFix = `
## HarnessFix

[Diagnosis prompt passages](https://github.com/HarnessFix/HarnessFix/tree/64796fed146871e3b6f0e4d7b456fdf079409f4f/failure_analysis) used in the Diagnosis plugin.

${read(path.join(root, 'licenses/harnessfix-64796fed.txt'))}`;
const outputs = new Map([
  ['docs/dependency-licenses.json', JSON.stringify(inventory, null, 2) + '\n'],
  ['licenses/node-dependencies.txt', '# Node dependency license texts\n\n' + nodeSections.join('\n')],
  ['licenses/THIRD_PARTY_NOTICES.md', summary + harnessFix],
]);
for (const [relative, content] of outputs) {
  const target = path.join(root, relative);
  if (check) {
    if (!existsSync(target) || read(target) !== content) throw new Error(`License inventory drift: ${relative}; regenerate after reviewing dependency changes`);
  } else {
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
}
console.log(`Dependency notices ${check ? 'checked' : 'generated'}: ${nodeEntries.length} Node packages; no dependency changes.`);
