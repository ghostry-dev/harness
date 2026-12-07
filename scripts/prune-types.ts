/**
 * Managed by the @ghostry meta repo
 * (.templates/library/scripts/prune-types.ts). Edit it there and run `bun
 * .scripts/sync.ts`; changes made here are overwritten.
 */
/**
 * `bun run build:prune`: trims a package's `dist/types` to what its
 * `package.json` `exports` can reach. Run it from the package directory, after
 * `build:types` and before `build:verify`, which type-checks what is left.
 *
 * tsc emits a `.d.ts` for every source module, JSDoc included, whether or not a
 * consumer can ever load it. This deletes the files that no entry point
 * reaches, and removes from the rest every declaration that no public type
 * refers to, with its JSDoc and any import it leaves unused. A declaration that
 * a public type refers to stays, exported or not, since the type needs it.
 * Removing a declaration can leave a file unreachable, so it repeats until
 * nothing changes. The names each entry point exports must come out the same.
 *
 * It uses the TypeScript 5 compiler API (the `typescript-5` devDependency),
 * since TypeScript 7 has none.
 */
import {
  readdirSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, relative, resolve } from "node:path";
import ts from "typescript-5";

const dir = realpathSync(process.cwd());
const typesDir = join(dir, "dist", "types");
const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
  name: string;
  exports?: unknown;
};

/** Every `types` target in `exports`, however deeply its conditions nest. */
function typesTargets(value: unknown, out: string[] = []): string[] {
  if (value !== null && typeof value === "object") {
    for (const [key, target] of Object.entries(value)) {
      if (key === "types" && typeof target === "string") {
        out.push(resolve(dir, target));
      } else {
        typesTargets(target, out);
      }
    }
  }
  return out;
}

const isOwn = (fileName: string) => fileName.startsWith(`${typesDir}/`);
const isDeclarationFile = (name: string) => /\.d\.[cm]?ts$/.test(name);

/** Every declaration file under `dist/types`. */
function declarationFiles(at = typesDir, out: string[] = []): string[] {
  for (const entry of readdirSync(at, { withFileTypes: true })) {
    const path = join(at, entry.name);
    if (entry.isDirectory()) declarationFiles(path, out);
    else if (isDeclarationFile(entry.name)) out.push(path);
  }
  return out;
}

/** Removes the empty directories under `at`, deepest first. */
function removeEmptyDirectories(at: string): boolean {
  let empty = true;
  for (const entry of readdirSync(at, { withFileTypes: true })) {
    if (entry.isDirectory() && removeEmptyDirectories(join(at, entry.name))) {
      rmdirSync(join(at, entry.name));
    } else {
      empty = false;
    }
  }
  return empty;
}

const bytesOf = (files: string[]) =>
  files.reduce((total, file) => total + statSync(file).size, 0);

const options: ts.CompilerOptions = {
  noEmit: true,
  skipLibCheck: true,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  types: [],
};

const entries = typesTargets(pkg.exports);
const outside = entries.filter((entry) => !isOwn(entry));
if (entries.length === 0) {
  console.log(`${pkg.name}: no \`types\` in exports; nothing to prune`);
  process.exit(0);
}
if (outside.length > 0) {
  console.error(
    `${pkg.name}: these \`types\` targets are outside dist/types, so what they reach can't be told apart from what is unused:\n  ${outside.join("\n  ")}`,
  );
  process.exit(1);
}

type Edit = { start: number; end: number; text: string };

type Pass = {
  /** Each entry point's exported names. */
  exported: Map<string, string[]>;
  removed: number;
  changed: boolean;
};

/**
 * The statements that declare something, which go when nothing reachable refers
 * to anything they declare. `declare global` and `declare module "…"` blocks
 * are never removed.
 */
function declaredBy(statement: ts.Statement): ts.Node[] | undefined {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.map((d) => d.name);
  }
  if (ts.isModuleDeclaration(statement)) {
    return ts.isIdentifier(statement.name) ? [statement.name] : undefined;
  }
  if (
    ts.isFunctionDeclaration(statement)
    || ts.isClassDeclaration(statement)
    || ts.isInterfaceDeclaration(statement)
    || ts.isTypeAliasDeclaration(statement)
    || ts.isEnumDeclaration(statement)
  ) {
    return statement.name ? [statement.name] : undefined;
  }
  return undefined;
}

function isModuleSyntax(statement: ts.Statement): boolean {
  return (
    ts.isImportDeclaration(statement)
    || ts.isImportEqualsDeclaration(statement)
    || ts.isExportDeclaration(statement)
    || ts.isExportAssignment(statement)
    || (ts.canHaveModifiers(statement)
      && (ts.getModifiers(statement) ?? []).some(
        (m) => m.kind === ts.SyntaxKind.ExportKeyword,
      ))
  );
}

/**
 * Where a removed statement's text starts: at the run of JSDoc comments right
 * before it, so its documentation goes with it while other comments, such as
 * `/// <reference>` directives, stay.
 */
function removalStart(file: ts.SourceFile, statement: ts.Statement): number {
  const comments = ts.getLeadingCommentRanges(file.text, statement.pos) ?? [];
  let start = statement.getStart(file);
  for (let i = comments.length - 1; i >= 0; i--) {
    const comment = comments[i]!;
    if (!file.text.startsWith("/**", comment.pos)) break;
    start = comment.pos;
  }
  return start;
}

/** Where a removed statement's text ends: after its line break. */
function removalEnd(file: ts.SourceFile, statement: ts.Statement): number {
  const match = /^[ \t]*\r?\n/.exec(file.text.slice(statement.end));
  return statement.end + (match ? match[0].length : 0);
}

function prunePass(): Pass {
  const program = ts.createProgram(entries, options);
  const checker = program.getTypeChecker();
  const target = (symbol: ts.Symbol) =>
    symbol.flags & ts.SymbolFlags.Alias
      ? checker.getAliasedSymbol(symbol)
      : symbol;

  const files = program.getSourceFiles().filter((f) => isOwn(f.fileName));
  const entryFiles = new Set(entries);

  /** Public: whatever an entry point exports, and their members, transitively. */
  const exported = new Map<string, string[]>();
  const reachable = new Set<ts.Symbol>();
  const queue: ts.Symbol[] = [];
  const reach = (symbol: ts.Symbol) => {
    const resolved = target(symbol);
    if (reachable.has(resolved)) return;
    reachable.add(resolved);
    queue.push(resolved);
  };
  const addPublic = (symbol: ts.Symbol) => {
    const resolved = target(symbol);
    if (reachable.has(resolved)) return;
    reach(resolved);
    const module = resolved.declarations?.some(ts.isSourceFile);
    if (module) checker.getExportsOfModule(resolved).forEach(addPublic);
    else resolved.exports?.forEach(addPublic);
  };
  for (const entry of entries) {
    const file = program.getSourceFile(entry);
    const module = file && checker.getSymbolAtLocation(file);
    if (!module) {
      console.error(`${pkg.name}: can't load ${relative(dir, entry)}`);
      process.exit(1);
    }
    const symbols = checker.getExportsOfModule(module);
    exported.set(entry, symbols.map((s) => s.name).sort());
    symbols.forEach(addPublic);
  }

  /** Reachable: anything a reachable declaration names, transitively. */
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) {
      const symbol = checker.getSymbolAtLocation(node);
      if (symbol) reach(symbol);
    }
    ts.forEachChild(node, visit);
  };
  for (const file of files) {
    for (const statement of file.statements) {
      if (ts.isModuleDeclaration(statement) && !declaredBy(statement)) {
        visit(statement);
      }
    }
  }
  while (queue.length > 0) {
    const symbol = queue.pop()!;
    for (const declaration of symbol.declarations ?? []) {
      if (!isOwn(declaration.getSourceFile().fileName)) continue;
      /** A module, as in `import * as M`, needs its exports, not every line. */
      if (ts.isSourceFile(declaration)) {
        checker.getExportsOfModule(symbol).forEach(reach);
      } else {
        visit(declaration);
      }
    }
  }

  const isReachable = (node: ts.Node) => {
    const symbol = checker.getSymbolAtLocation(node);
    return symbol !== undefined && reachable.has(target(symbol));
  };

  let removed = 0;
  let changed = false;
  for (const file of files) {
    const edits: Edit[] = [];
    const kept: ts.Statement[] = [];
    const remove = (statement: ts.Statement) => {
      edits.push({
        start: removalStart(file, statement),
        end: removalEnd(file, statement),
        text: "",
      });
      removed++;
    };
    const replace = (statement: ts.Statement, text: string) => {
      edits.push({ start: statement.getStart(file), end: statement.end, text });
      kept.push(statement);
    };

    for (const statement of file.statements) {
      const names = declaredBy(statement);
      if (names) {
        if (names.some(isReachable)) kept.push(statement);
        else remove(statement);
        continue;
      }
      if (
        ts.isExportAssignment(statement)
        && !entryFiles.has(file.fileName)
        && ts.isIdentifier(statement.expression)
        && !isReachable(statement.expression)
      ) {
        remove(statement);
        continue;
      }
      if (
        ts.isExportDeclaration(statement)
        && !entryFiles.has(file.fileName)
        && statement.exportClause
        && ts.isNamedExports(statement.exportClause)
        && statement.exportClause.elements.length > 0
      ) {
        const elements = statement.exportClause.elements;
        const live = elements.filter((element) => {
          const symbol = statement.moduleSpecifier
            ? checker.getSymbolAtLocation(element.name)
            : checker.getExportSpecifierLocalTargetSymbol(element);
          return symbol !== undefined && reachable.has(target(symbol));
        });
        if (live.length === 0) {
          remove(statement);
        } else if (live.length < elements.length) {
          const from = statement.moduleSpecifier
            ? ` from ${statement.moduleSpecifier.getText(file)}`
            : "";
          const type = statement.isTypeOnly ? "type " : "";
          const list = live.map((e) => e.getText(file)).join(", ");
          replace(statement, `export ${type}{ ${list} }${from};`);
        } else {
          kept.push(statement);
        }
        continue;
      }
      kept.push(statement);
    }
    if (edits.length === 0) continue;

    /** Imports that only removed declarations used go too. */
    const used = new Set<ts.Symbol>();
    const collect = (node: ts.Node): void => {
      if (ts.isExportSpecifier(node)) {
        const local = checker.getExportSpecifierLocalTargetSymbol(node);
        if (local) used.add(local);
      }
      if (ts.isIdentifier(node)) {
        const symbol = checker.getSymbolAtLocation(node);
        if (symbol) used.add(symbol);
      }
      ts.forEachChild(node, collect);
    };
    for (const statement of kept) {
      if (!ts.isImportDeclaration(statement)) collect(statement);
    }
    const isUsed = (name: ts.Identifier) => {
      const symbol = checker.getSymbolAtLocation(name);
      return symbol !== undefined && used.has(symbol);
    };
    for (const statement of file.statements) {
      if (!ts.isImportDeclaration(statement) || !statement.importClause) {
        continue;
      }
      const clause = statement.importClause;
      const parts: string[] = [];
      let dropped = false;
      if (clause.name) {
        if (isUsed(clause.name)) parts.push(clause.name.text);
        else dropped = true;
      }
      const bindings = clause.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) {
        if (isUsed(bindings.name)) parts.push(bindings.getText(file));
        else dropped = true;
      } else if (bindings) {
        const live = bindings.elements.filter((e) => isUsed(e.name));
        if (live.length < bindings.elements.length) dropped = true;
        if (live.length > 0) {
          parts.push(`{ ${live.map((e) => e.getText(file)).join(", ")} }`);
        }
      }
      if (!dropped) continue;
      if (parts.length === 0) {
        remove(statement);
        removed--;
        kept.splice(kept.indexOf(statement), 1);
        continue;
      }
      const type = clause.isTypeOnly ? "type " : "";
      const from = statement.moduleSpecifier.getText(file);
      const attributes = statement.attributes
        ? ` ${statement.attributes.getText(file)}`
        : "";
      kept.splice(kept.indexOf(statement), 1);
      replace(
        statement,
        `import ${type}${parts.join(", ")} from ${from}${attributes};`,
      );
    }

    let text = file.text;
    for (const edit of edits.sort((a, b) => b.start - a.start)) {
      text = text.slice(0, edit.start) + edit.text + text.slice(edit.end);
    }
    text = text.replace(/\n{3,}/g, "\n\n");
    if (!kept.some(isModuleSyntax)) text = `${text.trimEnd()}\nexport {};\n`;
    writeFileSync(file.fileName, text.replace(/^\n+/, ""));
    changed = true;
  }

  const live = new Set(files.map((f) => f.fileName));
  for (const file of declarationFiles()) {
    if (!live.has(file)) {
      rmSync(file);
      changed = true;
    }
  }
  removeEmptyDirectories(typesDir);

  return { exported, removed, changed };
}

const before = declarationFiles();
const bytesBefore = bytesOf(before);
let removed = 0;
let first: Pass | undefined;
let last: Pass;
let passes = 0;
do {
  if (++passes > 20) {
    console.error(`${pkg.name}: pruning hadn't settled after 20 passes`);
    process.exit(1);
  }
  last = prunePass();
  first ??= last;
  removed += last.removed;
} while (last.changed);

const lost: string[] = [];
for (const [entry, names] of first.exported) {
  const now = new Set(last.exported.get(entry));
  for (const name of names) {
    if (!now.has(name)) lost.push(`${relative(dir, entry)}: ${name}`);
  }
}
if (lost.length > 0) {
  console.error(
    `${pkg.name}: pruning removed exports, which is a bug in this script:\n  ${lost.join("\n  ")}`,
  );
  process.exit(1);
}

const after = declarationFiles();
const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;
console.log(
  `${pkg.name}: removed ${removed} declarations and ${before.length - after.length} of ${before.length} files; dist/types ${kb(bytesBefore)} → ${kb(bytesOf(after))}`,
);
