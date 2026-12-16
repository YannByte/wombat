import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { workspacePackages } from './workspace-packages.ts';

const publicDependencies = {
  protocol: [],
  'runtime': ['@wombat/protocol'],
  'plugins/workspace': ['@wombat/protocol', '@wombat/runtime'],
  'plugins/improvers/rules': ['@wombat/improvement', '@wombat/protocol', '@wombat/runtime', '@wombat/workspace'],
  'plugins/evaluation': ['@wombat/protocol', '@wombat/runtime', '@wombat/workspace'],
  'plugins/improvement': ['@wombat/protocol', '@wombat/runtime', '@wombat/workspace', '@wombat/evaluation'],
  'plugins/agents': ['@wombat/protocol', '@wombat/runtime', '@wombat/workspace'],
  'plugins/storage': ['@wombat/protocol', '@wombat/runtime'],
  'plugins/executors': ['@wombat/protocol', '@wombat/runtime', '@wombat/workspace', '@wombat/evaluation'],
  'plugins/evaluators': ['@wombat/protocol', '@wombat/runtime', '@wombat/evaluation'],
  'plugins/improvers/harness2': ['@wombat/protocol', '@wombat/runtime', '@wombat/improvement'],
  'plugins/renderers': ['@wombat/protocol', '@wombat/protocol/locale', '@wombat/runtime'],
  'apps/cli': ['@wombat/protocol', '@wombat/protocol/locale',
    ...workspacePackages.filter(p => p === 'runtime' || p.startsWith('plugins/')).map(p => '@wombat/' + path.basename(p))],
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

const ownsRecords = owner => ['plugins/workspace','plugins/improvers/rules','plugins/evaluation','plugins/improvement'].includes(owner);

function checkImport(owner, file, specifier) {
  const report = reason => issues.push(file + ': ' + reason + ' ' + specifier);
  if (specifier.startsWith('file:') || path.posix.isAbsolute(specifier) || path.win32.isAbsolute(specifier)) {
    report('absolute source import');
    return;
  }
  if (specifier.startsWith('.')) {
    const target = path.relative(path.join(root, owner), path.resolve(root, path.dirname(file), specifier))
      .split(path.sep).join('/');
    if (target.startsWith('../') || path.isAbsolute(target)) report('cross-package relative import');
    else if (owner === 'protocol' && !target.startsWith('src/')) report('protocol source import outside src');
    else if (owner === 'apps/cli' && !file.includes('/composition/') &&
        target.startsWith('src/composition/') && target !== 'src/composition/index.js')
      report('CLI must use public operations');
    return;
  }
  if (/^(?:cordis|@cordisjs)(?:\/|$)/.test(specifier) &&
      !(owner === 'runtime' && file === 'runtime/src/cordis.ts') &&
      !(owner.startsWith('plugins/') && file === owner + '/src/plugin.ts') &&
      !/^plugins\/(agents|evaluators)\/src\/[^/]+\/plugin\.ts$/.test(file)) report('Cordis outside composition');
  if (owner === 'protocol') return report('protocol must be portable and dependency-free');
  else if (owner==='runtime' || owner.startsWith('plugins/')) {
    if (specifier==='@wombat/protocol') return report('public transport belongs at the entry');
    if (specifier==='@wombat/protocol/shared' && publicDependencies[owner].includes('@wombat/protocol')) return;
    if (specifier==='@wombat/protocol/contracts' && owner!=='runtime' && publicDependencies[owner].includes('@wombat/protocol')) return;
    if (specifier==='@wombat/protocol/records' && ownsRecords(owner)) return;
  }
  if (specifier.startsWith('@wombat/') && !publicDependencies[owner].includes(specifier)) report('non-public package import');
  else if (owner === 'apps/cli' && !file.includes('/composition/') &&
      specifier.startsWith('@wombat/') && !['@wombat/protocol', '@wombat/protocol/locale'].includes(specifier))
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
  const methodNeutral=owner==='plugins/improvement' || file==='protocol/contracts/workspace.ts';
  const visit = node => {
    if (ts.isIdentifier(node)) {
      if (owner==='runtime' && /^(?:AssetFiles|ReportFiles|(?:Rules|Workspace|Evaluation|Improvement)Storage|RulesFiles|EvaluationFiles|EvaluationRun|Finding)$/.test(node.text))
        issues.push(file+': keep domain contracts with their owners '+node.text);
      if (owner==='plugins/improvement' && /^(EvaluationPorts|EvaluationContext)$/.test(node.text))
        issues.push(file+': use the public evaluation client '+node.text);
      if (methodNeutral && /^(?:parallelCompose|prepareProposals|ProposalBatch|compositions|composerSource|directions|strategy|ExplorationRound)$/.test(node.text))
        issues.push(file+': move Harness² scheduling into the method plugin');
      if (owner==='plugins/workspace' && /^(EvidenceResolver|resolveEvidence)$/.test(node.text))
        issues.push(file+': pass verified lesson evidence as data');
      if (owner==='plugins/evaluation' && /^(RoleContext|Advise|ReviewPending|advicePlugin)$/.test(node.text))
        issues.push(file+': common call contracts belong to Runtime');
      if (owner==='plugins/evaluators' && node.text==='EvaluationTrial')
        issues.push(file+': evaluators receive review samples and return verdicts');
    }
    if (methodNeutral && ts.isStringLiteralLike(node) &&
        /^(?:invariant|domain-specific|combined|merge|adopt|keep|harness2|parallel|sequential|proposer|composer|composition)$/.test(node.text))
      issues.push(file+': move Harness² policy into the method plugin '+node.text);
    if ((owner==='plugins/agents'||owner==='plugins/workspace') && ts.isStringLiteralLike(node) &&
        /^(?:config.structure|instruction.(?:entry|import)|skill.(?:manifest|reference)|hook.(?:activation|definition|target)|permission.task|workflow.entry)$/.test(node.text))
      issues.push(file+': static rule belongs to Rules '+node.text);
    if (owner.startsWith('plugins/') && owner!=='plugins/storage' &&
        (ts.isIdentifier(node) || ts.isStringLiteralLike(node))) {
      const key=/^(workspace|rules|evaluation|improvement)Storage$/i.exec(node.text);
      if (key && path.posix.basename(owner)!==key[1].toLowerCase())
        issues.push(file+': use the owning plugin service instead of foreign storage '+node.text);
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
      if (ts.isStringLiteralLike(specifier)) checkImport(owner, file, specifier.text);
      else issues.push(file + ': use a literal module specifier');
    }
    ts.forEachChild(node, visit);
  };
  visit(unit);
  if (owner === 'protocol' && unit.typeReferenceDirectives.length) issues.push(file + ': protocol must use portable types');
}

for (const directory of ['plugins','plugins/improvers','apps']) {
  for (const item of readdirSync(directory, {withFileTypes:true})) {
    if (item.isDirectory() && directory+'/'+item.name!=='plugins/improvers' && !workspacePackages.includes(directory+'/'+item.name))
      issues.push(directory+'/'+item.name+': package is missing from the build and dependency policy');
  }
}
inspect('protocol','protocol/contracts/workspace.ts');
for (const owner of workspacePackages) {
  if (!Object.hasOwn(publicDependencies, owner)) throw new Error('Missing dependency policy for ' + owner);
  const manifest = JSON.parse(readFileSync(path.join(owner, 'package.json'), 'utf8'));
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    for (const name of Object.keys(manifest[field] ?? {})) {
      if (owner === 'protocol' || ((name.startsWith('@wombat/') || owner === 'apps/cli') && !publicDependencies[owner].includes(name))) {
        issues.push(owner + '/package.json: unexpected ' + field + ' dependency ' + name);
      }
    }
  }
  const sources = sourceFiles(path.join(owner, 'src')).map(file => file.split(path.sep).join('/'));
  if (owner.startsWith('plugins/')) {
    if (!sources.includes(owner + '/src/plugin.ts')) issues.push(owner + ': missing Cordis entry src/plugin.ts');
    if (!manifest.dependencies?.cordis) issues.push(owner + '/package.json: missing direct Cordis dependency');
  }
  for (const source of sources) inspect(owner, source);
}
if (issues.length) {
  console.error(issues.join('\n'));
  process.exitCode = 1;
} else console.log('Protocol, Runtime, core plugins, capability plugins and CLI boundaries passed.');
