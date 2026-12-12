import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { workspacePackages } from './workspace-packages.ts';

const publicDependencies = {
  protocol: [],
  engine: ['@wombat/protocol', '@wombat/protocol/locale'],
  cli: ['@wombat/protocol', '@wombat/protocol/locale', '@wombat/engine', '@wombat/engine/runtime'],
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

function engineSourceAllowed(file, target) {
  const [, layer, domain] = file.split('/');
  const [, destination, owner, entry] = target.split('/');
  if (layer === 'domains') {
    return (destination === 'infra' && owner !== 'process.js') || destination === 'query-options.js' ||
      (destination === 'hosts' && owner === 'ports.js') || (destination === layer && domain === owner);
  }
  if (layer === 'application') {
    if (destination === 'domains') return entry === 'index.js';
    if (destination === 'hosts') return ['index.js', 'ports.js'].includes(owner) || entry === 'index.js';
    return destination !== undefined;
  }
  if (layer === 'hosts') return ['hosts', 'infra', 'query-options.js'].includes(destination);
  if (layer === 'infra') return ['infra', 'query-options.js'].includes(destination);
  return destination !== 'domains';
}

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
    else if (owner === 'engine' && target !== 'package.json' && !engineSourceAllowed(file.slice(owner.length + 1), target)) report('engine layer import');
    return;
  }
  if (owner === 'protocol') report('protocol must be portable and dependency-free');
  else if (specifier.startsWith('@wombat/') && !publicDependencies[owner].includes(specifier)) report('non-public package import');
  else if (owner === 'engine' && file.startsWith('engine/src/domains/') &&
      /^(?:node:)?(?:child_process|worker_threads|cluster)$/.test(specifier)) report('domain subprocess import');
  else if (/^@(opentui|inquirer)\//.test(specifier)) report('removed terminal library');
}

function inspect(owner, file) {
  const unit = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const visit = node => {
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

for (const owner of workspacePackages) {
  const manifest = JSON.parse(readFileSync(path.join(owner, 'package.json'), 'utf8'));
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    for (const name of Object.keys(manifest[field] ?? {})) {
      if (owner === 'protocol' || ((name.startsWith('@wombat/') || owner === 'cli') && !publicDependencies[owner].includes(name))) {
        issues.push(owner + '/package.json: unexpected ' + field + ' dependency ' + name);
      }
    }
  }
  for (const source of sourceFiles(path.join(owner, 'src'))) inspect(owner, source.split(path.sep).join('/'));
}
if (issues.length) {
  console.error(issues.join('\n'));
  process.exitCode = 1;
} else console.log('Protocol, engine, and CLI module boundaries passed.');
