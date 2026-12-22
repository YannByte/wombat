import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { pluginCategories, workspacePackageNames, workspacePackages } from './workspace-packages.ts';

const agentDependencies = ['@wombat/runtime', '@wombat/workspace', '@wombat/agent-support'];
const scorerDependencies = ['@wombat/runtime', '@wombat/evaluation'];

const publicDependencies = {
  'packages/runtime': [],
  'packages/agent-support': ['@wombat/runtime', '@wombat/workspace'],
  'plugins/workspace': ['@wombat/runtime'],
  'plugins/storage': ['@wombat/runtime'],
  'plugins/evaluation': ['@wombat/runtime', '@wombat/workspace'],
  'plugins/diagnosis': ['@wombat/runtime', '@wombat/workspace'],
  'plugins/improvement': ['@wombat/diagnosis', '@wombat/runtime', '@wombat/workspace', '@wombat/evaluation'],
  'plugins/agents/codex': agentDependencies,
  'plugins/agents/claude-code': agentDependencies,
  'plugins/agents/dsh': agentDependencies,
  'plugins/agents/antigravity': agentDependencies,
  'plugins/environments/local': ['@wombat/runtime', '@wombat/agent-support'],
  'plugins/evaluators/standard': ['@wombat/runtime', '@wombat/evaluation'],
  'plugins/scorers/standard': scorerDependencies,
  'plugins/improvers/harness2': ['@wombat/runtime', '@wombat/improvement'],
  'plugins/improvers/rules': ['@wombat/improvement', '@wombat/runtime'],
  'plugins/maintenance': ['@wombat/runtime'],
  'plugins/interfaces/native': [],
  'plugins/interfaces/cli': ['@wombat/workspace','@wombat/runtime','@wombat/maintenance','@wombat/evaluation','@wombat/improvement'],
  'packages/wombat': [
    '@wombat/maintenance/installation',
    ...workspacePackages
      .filter(p => p !== 'packages/wombat' && p !== 'packages/agent-support')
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
  if (owner==='plugins/interfaces/cli' && !typeOnly && /^@wombat\/(workspace|evaluation|improvement|runtime|maintenance)$/.test(specifier)) return report('CLI must use public operations');
  if (owner.startsWith('plugins/interfaces/') && /^(?:node:)?(?:child_process|net|http|https|worker_threads|cluster)(?:\/|$)/.test(specifier))
    return report('CLI must use public operations');
  if ((isMethod(owner) || isScorerPackage(owner)) && /^(?:node:)?(?:fs|os|child_process|worker_threads|cluster|net|http|https)(?:\/|$)/.test(specifier))
    return report('use an injected capability');
  if (owner==='packages/runtime' && /\/src\/(?:contracts|errors|generated\/.*)\.ts$/.test(file) &&
      !/^\.\/(?:errors|generated\/result)\.js$/.test(specifier)) return report('contracts must be portable and dependency-free');
  if (specifier.startsWith('file:') || path.posix.isAbsolute(specifier) || path.win32.isAbsolute(specifier)) {
    report('absolute source import');
    return;
  }
  if (file===owner+'/contracts.ts'||file===owner+'/contract-fields.ts') {
    if(specifier==='../../scripts/schema-fields.ts'||specifier==='./contract-fields.ts') return;
    const fields=/^\.\.\/(workspace|evaluation)\/contract-fields\.ts$/.exec(specifier);
    if(fields && publicDependencies[owner].includes('@wombat/'+fields[1])) return;
    return report('only import declared schema fields');
  }
  if (specifier.startsWith('.')) {
    const target = path.relative(path.join(root, owner), path.resolve(root, path.dirname(file), specifier))
      .split(path.sep).join('/');
    if (owner === 'plugins/scorers/standard' && /\/(blind|content|deterministic)\.ts$/.test(file) &&
        /^src\/(blind|content|deterministic|index|plugin)\./.test(target)) report('independent scorer components');
    if (target.startsWith('../') || path.isAbsolute(target)) report('cross-package relative import');
    else if (owner === 'packages/wombat' && !file.includes('/composition/') &&
        target.startsWith('src/composition/') && !['src/composition/index.js','src/composition/frontend.js'].includes(target))
      report('CLI must use public operations');
    return;
  }
  if (/^(?:cordis|@cordisjs)(?:\/|$)/.test(specifier) &&
      !(owner === 'packages/runtime' && file === 'packages/runtime/src/cordis.ts') &&
      !(owner.startsWith('plugins/') && file === owner + '/src/plugin.ts')) report('Cordis outside composition');
  if (owner==='packages/agent-support') {
    if (specifier==='@wombat/runtime/utilities') return;
    if (specifier==='@wombat/runtime' || specifier==='@wombat/workspace' && !typeOnly)
      return report('use only portable helpers or type-only Workspace contracts');
  }
  if (specifier === '@wombat/runtime/contracts' && publicDependencies[owner].includes('@wombat/runtime')) return;
  if (typeOnly && /^@wombat\/(workspace|evaluation)\/contracts$/.test(specifier)
      && publicDependencies[owner].includes(specifier.split('/contracts')[0])) return;
  if (specifier.startsWith('@wombat/') && !publicDependencies[owner].includes(specifier)) report('non-public package import');
  else if (owner === 'packages/wombat' && !file.includes('/composition/') &&
      specifier.startsWith('@wombat/') && !['@wombat/runtime/contracts', '@wombat/interface-cli','@wombat/maintenance/installation'].includes(specifier))
    report('CLI must use public operations');
  else if (owner === 'packages/runtime' && !['node:path', 'node:crypto', 'cordis'].includes(specifier) ||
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
  const methodNeutral = owner === 'plugins/improvement' && !file.includes('/src/generated/');
  const visit = node => {
    if (ts.isIdentifier(node)) {
      if (owner === 'packages/runtime' && /^(?:DiagnosisResult|TaskReply|CatalogReply|AssetFiles|(?:Diagnosis|Workspace|Evaluation|Improvement)Storage|DiagnosisFiles|EvaluationFiles|EvaluationRun|Finding)$/.test(node.text))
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
    if (owner==='packages/runtime' && ts.isStringLiteralLike(node) &&
        /^(?:diagnoser|diagnosis|improvement|evaluation|proposal|reflection)$/.test(node.text))
      issues.push(file+': select business roles in the host');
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
  if (owner === 'packages/runtime' && unit.typeReferenceDirectives.length) issues.push(file + ': Runtime contracts must use portable types');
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


for (const owner of workspacePackages) {
  if (!Object.hasOwn(publicDependencies, owner)) throw new Error('Missing dependency policy for ' + owner);
  const manifest = JSON.parse(readFileSync(path.join(root, owner, 'package.json'), 'utf8'));
  if (manifest.name && manifest.name !== workspacePackageNames[owner]) {
    issues.push(owner + '/package.json: package name must match ' + workspacePackageNames[owner]);
  }
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    for (const name of Object.keys(manifest[field] ?? {})) {
      if (owner === 'packages/runtime' && name!=='cordis' || ((name.startsWith('@wombat/') || owner === 'packages/wombat') && !publicDependencies[owner].includes(name))) {
        issues.push(owner + '/package.json: unexpected ' + field + ' dependency ' + name);
      }
      if (owner==='packages/agent-support' && /^(?:cordis|@cordisjs)(?:\/|$)/.test(name)) {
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
  for(const input of ['contracts.ts','contract-fields.ts']) if(existsSync(owner+'/'+input)) inspect(owner,owner+'/'+input);
}

if (issues.length) {
  console.error(issues.join('\n'));
  process.exitCode = 1;
} else console.log('Runtime, host, internal libraries, plugins and CLI boundaries passed.');
