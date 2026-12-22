import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { pluginCategories, workspacePackageNames, workspacePackages } from './workspace-packages.ts';

const agentDependencies = ['@wombat/protocol', '@wombat/runtime', '@wombat/workspace', '@wombat/agent-support'];
const scorerDependencies = ['@wombat/protocol', '@wombat/runtime', '@wombat/evaluation'];

const publicDependencies = {
  protocol: [],
  runtime: ['@wombat/protocol'],
  'packages/agent-support': ['@wombat/protocol', '@wombat/runtime', '@wombat/workspace'],
  'plugins/workspace': ['@wombat/protocol', '@wombat/runtime'],
  'plugins/storage': ['@wombat/protocol', '@wombat/runtime'],
  'plugins/evaluation': ['@wombat/protocol', '@wombat/runtime', '@wombat/workspace'],
  'plugins/diagnosis': ['@wombat/protocol', '@wombat/runtime', '@wombat/workspace'],
  'plugins/improvement': ['@wombat/diagnosis', '@wombat/protocol', '@wombat/runtime', '@wombat/workspace', '@wombat/evaluation'],
  'plugins/agents/codex': agentDependencies,
  'plugins/agents/claude-code': agentDependencies,
  'plugins/agents/dsh': agentDependencies,
  'plugins/agents/antigravity': agentDependencies,
  'plugins/environments/local': ['@wombat/protocol', '@wombat/runtime', '@wombat/agent-support'],
  'plugins/evaluators/standard': ['@wombat/protocol', '@wombat/evaluation'],
  'plugins/scorers/standard': scorerDependencies,
  'plugins/improvers/harness2': ['@wombat/protocol', '@wombat/runtime', '@wombat/improvement'],
  'plugins/improvers/rules': ['@wombat/improvement', '@wombat/protocol'],
  'plugins/maintenance': ['@wombat/protocol'],
  'plugins/interfaces/cli': ['@wombat/protocol','@wombat/protocol/locale','@wombat/runtime','@wombat/maintenance','@wombat/evaluation','@wombat/improvement'],
  'apps/wombat': [
    '@wombat/maintenance/installation',
    '@wombat/protocol',
    ...workspacePackages
      .filter(p => p === 'runtime' || p.startsWith('packages/') || p.startsWith('plugins/'))
      .map(p => workspacePackageNames[p]),
  ],
};

const root = process.cwd();
const issues = [];

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(file);
    return /\.[cm]?[jt]sx?$/.test(file) ? [file] : [];
  });
}

const ownsRecords = owner => ['plugins/workspace', 'plugins/diagnosis', 'plugins/evaluation', 'plugins/improvement'].includes(owner);
const isAgentPackage = owner => owner.startsWith('plugins/agents/');
const isMethod = owner => owner.startsWith('plugins/evaluators/');
const isScorerPackage = owner => owner.startsWith('plugins/scorers/');

function checkImport(owner, file, specifier, typeOnly=false) {
  const report = reason => issues.push(file + ': ' + reason + ' ' + specifier);
  if (owner==='plugins/interfaces/cli' && !typeOnly && /^@wombat\/(evaluation|improvement|runtime|maintenance)$/.test(specifier)) return report('CLI must use public operations');
  if (owner==='plugins/interfaces/cli' && /^(?:node:)?(?:child_process|net|http|https|worker_threads|cluster)(?:\/|$)/.test(specifier))
    return report('CLI must use public operations');
  if ((isMethod(owner) || isScorerPackage(owner)) && /^(?:node:)?(?:fs|os|child_process|worker_threads|cluster|net|http|https)(?:\/|$)/.test(specifier))
    return report('use an injected capability');
  if (specifier.startsWith('file:') || path.posix.isAbsolute(specifier) || path.win32.isAbsolute(specifier)) {
    report('absolute source import');
    return;
  }
  if (specifier.startsWith('.')) {
    const target = path.relative(path.join(root, owner), path.resolve(root, path.dirname(file), specifier))
      .split(path.sep).join('/');
    if (owner === 'plugins/scorers/standard' && /\/(blind|content|deterministic)\.ts$/.test(file) &&
        /^src\/(blind|content|deterministic|index|plugin)\./.test(target)) report('independent scorer components');
    if (target.startsWith('../') || path.isAbsolute(target)) report('cross-package relative import');
    else if (owner === 'protocol' && !target.startsWith('src/')) report('protocol source import outside src');
    else if (owner === 'apps/wombat' && !file.includes('/composition/') &&
        target.startsWith('src/composition/') && !['src/composition/index.js','src/composition/frontend.js'].includes(target))
      report('CLI must use public operations');
    return;
  }
  if (/^(?:cordis|@cordisjs)(?:\/|$)/.test(specifier) &&
      !(owner === 'runtime' && file === 'runtime/src/cordis.ts') &&
      !(owner.startsWith('plugins/') && file === owner + '/src/plugin.ts')) report('Cordis outside composition');
  if (owner === 'protocol') return report('protocol must be portable and dependency-free');
  else if (owner === 'runtime' || owner.startsWith('packages/') || owner.startsWith('plugins/')) {
    if (specifier === '@wombat/protocol' && owner!=='plugins/interfaces/cli') return report('public transport belongs at the entry');
    if (specifier === '@wombat/protocol/shared' && publicDependencies[owner].includes('@wombat/protocol')) return;
    if (specifier === '@wombat/protocol/contracts' && owner !== 'runtime' && publicDependencies[owner].includes('@wombat/protocol')) return;
    if (specifier === '@wombat/protocol/records' && ownsRecords(owner)) return;
  }
  if (specifier.startsWith('@wombat/') && !publicDependencies[owner].includes(specifier)) report('non-public package import');
  else if (owner === 'apps/wombat' && !file.includes('/composition/') &&
      specifier.startsWith('@wombat/') && !['@wombat/protocol', '@wombat/interface-cli','@wombat/maintenance/installation'].includes(specifier))
    report('CLI must use public operations');
  else if (owner === 'runtime' && !['node:path', 'node:crypto', 'cordis'].includes(specifier) ||
      owner !== 'plugins/storage' && /^(?:node:)?sqlite$/.test(specifier) ||
      ownsRecords(owner) && /^(?:node:)?(?:fs(?:\/promises)?|os|child_process|worker_threads|cluster)$/.test(specifier))
    report('use an injected capability');
  else if (/^@(opentui|inquirer)\//.test(specifier)) report('removed terminal library');
}

function inspect(owner, file) {
  const unit = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  if (owner.startsWith('plugins/') && file === owner + '/src/plugin.ts') {
    const native = unit.statements.some(node => ts.isImportDeclaration(node) &&
      node.moduleSpecifier.text === 'cordis' && node.importClause && !node.importClause.isTypeOnly);
    if (!native) issues.push(file + ': register services directly with Cordis');
  }
  const methodNeutral = owner === 'plugins/improvement' || file === 'protocol/contracts/workspace.ts';
  const visit = node => {
    if (ts.isIdentifier(node)) {
      if (owner === 'runtime' && /^(?:AssetFiles|(?:Diagnosis|Workspace|Evaluation|Improvement)Storage|DiagnosisFiles|EvaluationFiles|EvaluationRun|Finding)$/.test(node.text))
        issues.push(file + ': keep domain contracts with their owners ' + node.text);
      if (owner === 'plugins/improvement' && /^(EvaluationPorts|EvaluationContext)$/.test(node.text))
        issues.push(file + ': use the public evaluation client ' + node.text);
      if (methodNeutral && /^(?:parallelCompose|prepareProposals|ProposalBatch|compositions|composerSource|directions|strategy|ExplorationRound)$/.test(node.text))
        issues.push(file + ': move Harness² scheduling into the method plugin');
      if (owner === 'plugins/workspace' && /^(EvidenceResolver|resolveEvidence)$/.test(node.text))
        issues.push(file + ': pass verified lesson evidence as data');
      if (owner === 'plugins/evaluation' && /^(RoleContext|Advise|ReviewPending|advicePlugin)$/.test(node.text))
        issues.push(file + ': common call contracts belong to Runtime');
      if (isMethod(owner) && /^(?:agentSessions|structuredCall|executionScope|reviewAgent|runTrial|evaluationStorage|sessionChecks|environmentCheck|fetch|process)$/.test(node.text))
        issues.push(file + ': methods receive only explicit inputs');
      if (isScorerPackage(owner) && node.text === 'EvaluationTrial')
        issues.push(file + ': scorers receive review samples and return verdicts');
    }
    if ((isMethod(owner) || isScorerPackage(owner)) && ts.isPropertyAssignment(node) &&
        (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name)) && node.name.text === 'inject') {
      const modelReview = isScorerPackage(owner) && ts.isObjectLiteralExpression(node.parent) &&
        node.parent.properties.some(p => ts.isPropertyAssignment(p) && p.name.getText() === 'name' &&
          ts.isStringLiteralLike(p.initializer) && ['scorer.content', 'scorer.blind'].includes(p.initializer.text));
      if (!ts.isArrayLiteralExpression(node.initializer) ||
          node.initializer.elements.some(item => !modelReview || !ts.isStringLiteralLike(item) || item.text !== 'structuredCall'))
        issues.push(file + ': unexpected evaluation capability injection');
    }
    if (methodNeutral && ts.isStringLiteralLike(node) &&
        /^(?:invariant|domain-specific|combined|merge|adopt|keep|harness2|parallel|sequential|proposer|composer|composition)$/.test(node.text))
      issues.push(file + ': move Harness² policy into the method plugin ' + node.text);
    if ((isAgentPackage(owner) || owner === 'packages/agent-support' || owner === 'plugins/workspace') && ts.isStringLiteralLike(node) &&
        /^(?:config.structure|instruction.(?:entry|import)|skill.(?:manifest|reference)|hook.(?:activation|definition|target)|permission.task|workflow.entry)$/.test(node.text))
      issues.push(file + ': static rule belongs to Diagnosis ' + node.text);
    if (owner.startsWith('plugins/') && owner !== 'plugins/storage' &&
        (ts.isIdentifier(node) || ts.isStringLiteralLike(node))) {
      const key = /^(workspace|diagnosis|evaluation|improvement)Storage$/i.exec(node.text);
      if (key && path.posix.basename(owner) !== key[1].toLowerCase())
        issues.push(file + ': use the owning plugin service instead of foreign storage ' + node.text);
    }
    let specifier;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) specifier = node.moduleSpecifier;
    else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      specifier = node.moduleReference.expression;
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) specifier = node.argument.literal;
    else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      specifier = node.arguments[0];
    }
    if (specifier) {
      if ((isMethod(owner) || isScorerPackage(owner)) && ts.isStringLiteralLike(specifier) && specifier.text === '@wombat/evaluation') {
        const clause = ts.isImportDeclaration(node) && node.importClause;
        if (!clause || !clause.isTypeOnly && (clause.name || !clause.namedBindings ||
            !ts.isNamedImports(clause.namedBindings) || !clause.namedBindings.elements.every(item => item.isTypeOnly)))
          issues.push(file + ': import only Evaluation contract types');
      }
      if (ts.isStringLiteralLike(specifier)) checkImport(owner, file, specifier.text, ts.isImportTypeNode(node) || ts.isImportDeclaration(node) && !!node.importClause?.isTypeOnly);
      else issues.push(file + ': use a literal module specifier');
    }
    ts.forEachChild(node, visit);
  };
  visit(unit);
  if (owner === 'protocol' && unit.typeReferenceDirectives.length) issues.push(file + ': protocol must use portable types');
}

const categoryDirs = new Set(pluginCategories.map(name => 'plugins/' + name));
for (const category of categoryDirs) {
  if (existsSync(path.join(root, category, 'package.json')))
    issues.push(category + '/package.json: category directory must not own a package manifest');
  if (existsSync(path.join(root, category, 'src')))
    issues.push(category + '/src: category directory must not contain aggregate exports or source');
}

for (const directory of ['packages', 'plugins', ...categoryDirs, 'apps']) {
  if (!existsSync(path.join(root, directory))) continue;
  for (const item of readdirSync(path.join(root, directory), { withFileTypes: true })) {
    const candidate = directory + '/' + item.name;
    if (item.isDirectory() && !categoryDirs.has(candidate) && !workspacePackages.includes(candidate))
      issues.push(candidate + ': package is missing from the build and dependency policy');
  }
}

inspect('protocol', 'protocol/contracts/workspace.ts');
for (const owner of workspacePackages) {
  if (!Object.hasOwn(publicDependencies, owner)) throw new Error('Missing dependency policy for ' + owner);
  const manifest = JSON.parse(readFileSync(path.join(root, owner, 'package.json'), 'utf8'));
  if (manifest.name && manifest.name !== workspacePackageNames[owner]) {
    issues.push(owner + '/package.json: package name must match ' + workspacePackageNames[owner]);
  }
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    for (const name of Object.keys(manifest[field] ?? {})) {
      if (owner === 'protocol' || ((name.startsWith('@wombat/') || owner === 'apps/wombat') && !publicDependencies[owner].includes(name))) {
        issues.push(owner + '/package.json: unexpected ' + field + ' dependency ' + name);
      }
      if (owner.startsWith('packages/') && /^(?:cordis|@cordisjs)(?:\/|$)/.test(name)) {
        issues.push(owner + '/package.json: internal library must not depend on Cordis');
      }
    }
  }
  const sources = sourceFiles(path.join(root, owner, 'src')).map(file => path.relative(root, file).split(path.sep).join('/'));
  if (owner.startsWith('plugins/')) {
    if (!sources.includes(owner + '/src/plugin.ts')) issues.push(owner + ': missing Cordis entry src/plugin.ts');
    if (!manifest.dependencies?.cordis) issues.push(owner + '/package.json: missing direct Cordis dependency');
  }
  for (const source of sources) inspect(owner, source);
}

if (issues.length) {
  console.error(issues.join('\n'));
  process.exitCode = 1;
} else console.log('Protocol, Runtime, internal libraries, core plugins, capability plugins and CLI boundaries passed.');
