import { Language, Parser, type Node } from 'web-tree-sitter';
import { grammar, runtime } from './bash-wasm.js';

await Parser.init(typeof runtime === 'string' ? { locateFile: () => runtime } : { wasmBinary: runtime });
const parser = new Parser();
parser.setLanguage(await Language.load(grammar));

export type Invocation = {
  executable: string;
  args: (string | undefined)[];
  operator?: string;
  redirected: boolean;
  unmatchedRead?: boolean;
  conditional?: boolean;
  background?: boolean;
  uncertain: boolean;
  script?: { manager: string; name: string };
};
// Read only literal syntax. Never expand variables, globs or substitutions.
function literal(word: Node | null): string | undefined {
  if (!word) return;
  switch (word.type) {
    case 'word':
    case 'number':
      return /[\\*?[\]{}~]/.test(word.text) ? undefined : word.text;
    case 'raw_string':
      return word.text.slice(1, -1);
    case 'string':
      if (!word.namedChildren.every((part) => part?.type === 'string_content')) return;
      return word.text.slice(1, -1).replace(/\\(["`$\\])/g, '$1');
    case 'concatenation': {
      const parts = word.namedChildren.map(literal);
      if (!parts.includes(undefined)) return parts.join('');
    }
  }
}

const builtins = new Set([
  'run',
  'exec',
  'dlx',
  'install',
  'add',
  'remove',
  'uninstall',
  'update',
  'ci',
  'publish',
  'config',
  'init',
]);
function scriptIndex(executable: string, args: (string | undefined)[]) {
  const offset = executable === 'corepack' ? 1 : 0;
  return args[offset] === 'run' ? offset + 1 : offset;
}

function scriptFor(executable: string, args: (string | undefined)[]) {
  const manager = executable === 'corepack' ? args[0] : executable;
  if (!manager || !['npm', 'pnpm', 'yarn', 'bun'].includes(manager)) return;
  const index = scriptIndex(executable, args);
  const name = args[index];
  if (!name || !/^[a-zA-Z0-9_][\w:.-]{0,99}$/.test(name) || (args[index - 1] !== 'run' && builtins.has(name)))
    return;
  return { manager, name };
}

// Keep argv boundaries intact. A quoted executable or argument can contain
// spaces, so joining the words and matching the prefix can name a different file.
export function scriptTarget(call: Invocation) {
  const { executable, args } = call;
  let index = 0;
  if (executable === 'node') {
    while (args[index] === '--import' || args[index] === '--require') {
      const module = args[index + 1];
      if (!module || !/^[\w./-]+$/.test(module)) return;
      index += 2;
    }
  }
  const target = /^(?:bash|sh|node|python3?|pwsh)$/.test(executable) ? args[index] : executable;
  if (!target || !/^(?:\.\/)?(?:[\w-]+\/)*[\w.-]+\.(?:[cm]?[jt]s|sh|py|ps1)$/.test(target)) return;
  const name = target.replace(/^\.\//, '');
  if (!name.split('/').some((part) => part.startsWith('.') || ['node_modules', 'vendor', 'dist'].includes(part)))
    return name;
}

function withTree<T>(source: string, read: (root: Node) => T): T | undefined {
  if (!source || source.length > 16384 || source.includes('\0')) return;
  const deadline = performance.now() + 100;
  const tree = parser.parse(source, null, { progressCallback: () => performance.now() > deadline });
  if (!tree) {
    parser.reset();
    return;
  }
  try {
    const root = tree.rootNode;
    if (!root.hasError) return read(root);
  } finally {
    tree.delete();
  }
}

// Inventory of syntax only. A conditional branch, pipeline or redirected
// command needs its own result to prove execution. Do not visit substitutions,
// here-documents, function definitions or unselected control-flow bodies.
function inventory(root: Node) {
  const commands: Invocation[] = [];
  let relocated = false;
  // Compare syntax only. Never resolve a variable or open a log path.
  let capture: { writer: Invocation; path: string; variable?: string } | undefined;

  function visit(node: Node, op?: string, redirected = false, depth = 0): boolean {
    if (depth > 48) return false;
    switch (node.type) {
      case 'program':
      case 'list':
      case 'pipeline':
      case 'subshell':
      case 'compound_statement': {
        const children = node.children;
        let operator = op;
        for (const [i, child] of children.entries()) {
          if (!child) return false;
          if (child.type === 'comment') continue;
          if (!child.isNamed) {
            if (['&&', '||', '|', '|&'].includes(child.type)) operator = child.type;
            continue;
          }
          const background = children[i + 1]?.type === '&';
          const start = commands.length;
          if (!visit(child, background ? '&' : operator, redirected, depth + 1)) return false;
          if (background || operator === '&&' || operator === '||') {
            for (const call of commands.slice(start)) {
              if (background) call.background = true;
              else call.conditional = true;
            }
          }
          operator = ';';
        }
        return true;
      }
      case 'redirected_statement': {
        const body = node.childForFieldName('body');
        // Bash can place arguments after a redirect. The grammar groups these
        // with the destination, so they cannot safely be ignored (e.g. --cwd).
        const redirects = node.childrenForFieldName('redirect');
        if (redirects.some((r) => !r || r.childrenForFieldName('destination').length > 1)) return false;
        const start = commands.length;
        if (!body || !visit(body, op, true, depth + 1)) return false;
        const first = redirects[0];
        const writer = commands[start];
        if (commands.length === start + 1 && writer.script && !writer.uncertain &&
            first?.firstChild?.type === '>' && redirects.slice(1).every((r) => r?.text === '2>&1')) {
          const destination = first.childForFieldName('destination');
          const path = destination?.text;
          const variable = path?.match(/^"\$([a-zA-Z_]\w*)"$/)?.[1];
          if (path && (literal(destination) || variable)) capture = { writer, path, variable };
        }
        return true;
      }
      case 'declaration_command':
        capture = undefined;
        // An export with assignments is setup. Never descend into its values
        // (including command substitutions) or treat printed declarations as setup.
        return node.firstChild?.type === 'export' && node.namedChildCount > 0 &&
          node.namedChildren.every((child) => child?.type === 'variable_assignment');
      case 'variable_assignment': {
        // Saving the exit status is transparent unless it overwrites the path.
        const saved = /^([a-zA-Z_]\w*)=\$\?$/.exec(node.text);
        if (!saved || saved[1] === capture?.variable) capture = undefined;
        return true;
      }
      case 'command': {
        if (commands.length >= 128) return false;
        const name = node.childForFieldName('name');
        const words = [
          literal(name?.firstNamedChild ?? null),
          ...node.childrenForFieldName('argument').map(literal),
        ];
        if (words[0] === 'env') {
          words.shift();
          while (words[0] && /^[a-zA-Z_]\w*=/.test(words[0])) words.shift();
        }
        const executable = words.shift();
        if (!executable) return false;
        if (
          ['cd', 'pushd', 'popd'].includes(executable) ||
          words.some((arg) => arg && /^(?:-C|(?:--dir|--cwd|--prefix)(?:=|$))/.test(arg))
        )
          relocated = true;
        const reader = ['head', 'tail', 'cat'].includes(executable);
        const options = words.slice(0, -1);
        const readsCapture = capture && !capture.writer.conditional && !capture.writer.background &&
          reader && !redirected && node.childrenForFieldName('argument').at(-1)?.text === capture.path &&
          (!options.length || (executable !== 'cat' && (
            (options.length === 1 && /^-\d+$/.test(options[0] ?? '')) ||
            (options.length === 2 && options[0] === '-n' && /^\d+$/.test(options[1] ?? ''))
          )));
        const unmatchedRead = reader && !readsCapture &&
          (words.some((arg) => !arg?.startsWith('-')) || (redirected && op !== '|' && op !== '|&'));
        capture = undefined;
        commands.push({
          executable,
          unmatchedRead,
          args: words,
          operator: op,
          redirected: redirected || !!node.childForFieldName('redirect'),
          uncertain: words.includes(undefined),
          script: scriptFor(executable, words),
        });
        return true;
      }
      default:
        return false;
    }
  }

  if (visit(root)) return { commands, relocated };
}

export function shellInvocations(source: string) {
  return withTree(source, inventory);
}

// Use the same bounds and project scope for implementation discovery and
// corroboration of a child reported by a different checkout.
export function manifestCommands(body: string) {
  const view = body.length <= 4096 ? shellInvocations(body) : undefined;
  if (view && !view.relocated && view.commands.length <= 12) return view.commands;
}

// A single literal invocation may identify an entry even with trailing options.
// Keep the original spelling for exact command requirements.
export function packageEntry(source: string) {
  if (!/^(?:corepack\s+)?(?:npm|pnpm|yarn|bun)\s/.test(source)) return;
  return withTree(source, (root) => {
    // Counting commands alone misses assignments and background operators.
    const command = root.firstNamedChild;
    if (root.childCount !== 1 || command?.type !== 'command') return;
    const view = inventory(command);
    const call = view?.commands[0];
    if (!call?.script || view?.relocated || call.uncertain || call.redirected) return;
    const last = command.childrenForFieldName('argument')[scriptIndex(call.executable, call.args)];
    if (!last) return;
    const entry = source.slice(0, last.endIndex);
    return { ...call.script, entry, exact: entry === source };
  });
}
export const defaultTestEntry = /^(?:npm|pnpm|yarn|bun)(?: run)? test$/;
