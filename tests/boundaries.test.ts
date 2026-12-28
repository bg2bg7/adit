import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

export type PackageName =
  "raws" | "sim-core" | "civ-core" | "protocol" | "plugins-std" | "client-sdl";

export type ViolationCode =
  | "DAG_FORBIDDEN_IMPORT"
  | "DAG_DEEP_SUBPATH"
  | "CROSS_PACKAGE_RELATIVE_IMPORT"
  | "PROTOCOL_VALUE_IMPORT"
  | "PROTOCOL_FORBIDDEN_EXPORT"
  | "CORE_FORBIDDEN_MODULE"
  | "CORE_FORBIDDEN_GLOBAL"
  | "CORE_CLASS_FORBIDDEN"
  | "TYPE_ESCAPE_CAST"
  | "SUPPRESSION_COMMENT";

export interface BoundaryViolation {
  readonly code: ViolationCode;
  readonly message: string;
  readonly line: number;
  readonly file: string;
}

const ALLOWED_INTERNAL_IMPORTS: Readonly<Record<PackageName, readonly string[]>> = {
  raws: [],
  "sim-core": ["@adit/raws"],
  "civ-core": ["@adit/raws"],
  protocol: ["@adit/raws", "@adit/sim-core", "@adit/civ-core"],
  "plugins-std": ["@adit/protocol", "@adit/raws"],
  "client-sdl": ["@adit/protocol", "@adit/raws"],
};

const CORE_PACKAGES: ReadonlySet<PackageName> = new Set(["sim-core", "civ-core"]);
const PROTOCOL_TYPE_ONLY_DEPS: ReadonlySet<string> = new Set(["@adit/sim-core", "@adit/civ-core"]);
const PROTOCOL_FORBIDDEN_EXPORTS: ReadonlySet<string> = new Set([
  "WorldState",
  "CivWorldState",
  "stepWorld",
  "stepCiv",
]);

const FORBIDDEN_CORE_MODULES: ReadonlySet<string> = new Set([
  "fs",
  "path",
  "os",
  "net",
  "http",
  "https",
  "child_process",
  "worker_threads",
  "crypto",
  "bun",
]);

const FORBIDDEN_CORE_GLOBALS: ReadonlySet<string> = new Set([
  "Date",
  "performance",
  "setTimeout",
  "setInterval",
  "setImmediate",
  "fetch",
  "WebSocket",
  "Worker",
  "Bun",
  "process",
]);

const DOUBLE_CAST_ALLOWLIST: ReadonlySet<string> = new Set(["pkg/client-sdl/src/ffi.ts"]);

const SUPPRESSION_REGEX = /@ts-ignore|@ts-expect-error|biome-ignore/;

function isForbiddenCoreModuleSpecifier(specifier: string): boolean {
  if (FORBIDDEN_CORE_MODULES.has(specifier)) return true;
  if (specifier.startsWith("node:") || specifier.startsWith("bun:")) return true;
  if (specifier.toLowerCase().includes("sdl")) return true;
  return false;
}

function getLine(sf: ts.SourceFile, pos: number): number {
  return sf.getLineAndCharacterOfPosition(pos).line + 1;
}

function checkModuleSpecifier(
  pkgName: PackageName,
  relPath: string,
  specifier: string,
  sf: ts.SourceFile,
  pos: number,
  violations: BoundaryViolation[],
): void {
  const line = getLine(sf, pos);

  if (specifier.startsWith("@adit/")) {
    const parts = specifier.split("/");
    if (parts.length > 2) {
      violations.push({
        code: "DAG_DEEP_SUBPATH",
        message: `Deep workspace subpath import "${specifier}" is forbidden; import package root only.`,
        line,
        file: relPath,
      });
      return;
    }
    const allowed = ALLOWED_INTERNAL_IMPORTS[pkgName];
    if (!allowed.includes(specifier)) {
      violations.push({
        code: "DAG_FORBIDDEN_IMPORT",
        message: `Package "@adit/${pkgName}" may not import "${specifier}".`,
        line,
        file: relPath,
      });
    }
    return;
  }

  if (specifier.startsWith(".")) {
    const fileDir = path.posix.dirname(relPath);
    const resolved = path.posix.normalize(path.posix.join(fileDir, specifier));
    const pkgRoot = `pkg/${pkgName}/`;
    if (!resolved.startsWith(pkgRoot) && resolved !== `pkg/${pkgName}`) {
      violations.push({
        code: "CROSS_PACKAGE_RELATIVE_IMPORT",
        message: `Relative import "${specifier}" escapes "${pkgRoot}" (resolved to "${resolved}").`,
        line,
        file: relPath,
      });
    }
    return;
  }

  if (CORE_PACKAGES.has(pkgName) && isForbiddenCoreModuleSpecifier(specifier)) {
    violations.push({
      code: "CORE_FORBIDDEN_MODULE",
      message: `Package "@adit/${pkgName}" may not import non-deterministic or I/O module "${specifier}".`,
      line,
      file: relPath,
    });
  }
}

function isPropertyOrBindingName(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return true;
  if (ts.isPropertyAssignment(parent) && parent.name === node) return true;
  if (ts.isPropertySignature(parent) && parent.name === node) return true;
  if (ts.isMethodSignature(parent) && parent.name === node) return true;
  if (ts.isMethodDeclaration(parent) && parent.name === node) return true;
  if (ts.isParameter(parent) && parent.name === node) return true;
  if (ts.isVariableDeclaration(parent) && parent.name === node) return true;
  if (ts.isFunctionDeclaration(parent) && parent.name === node) return true;
  if (ts.isTypeAliasDeclaration(parent) && parent.name === node) return true;
  if (ts.isInterfaceDeclaration(parent) && parent.name === node) return true;
  if (ts.isEnumMember(parent) && parent.name === node) return true;
  if (ts.isEnumDeclaration(parent) && parent.name === node) return true;
  if (ts.isImportSpecifier(parent) && (parent.name === node || parent.propertyName === node)) {
    return true;
  }
  if (ts.isExportSpecifier(parent) && (parent.name === node || parent.propertyName === node)) {
    return true;
  }
  if (ts.isBindingElement(parent) && (parent.name === node || parent.propertyName === node)) {
    return true;
  }
  if (ts.isLabeledStatement(parent) && parent.label === node) return true;
  if (ts.isShorthandPropertyAssignment(parent) && parent.name === node) return false;
  return false;
}

function isTypeEscapeAssertion(node: ts.AsExpression): boolean {
  const targetKind = node.type.kind;
  if (targetKind === ts.SyntaxKind.UnknownKeyword || targetKind === ts.SyntaxKind.AnyKeyword) {
    return true;
  }
  if (ts.isAsExpression(node.expression)) {
    return true;
  }
  return false;
}

function checkProtocolImport(
  node: ts.ImportDeclaration,
  specifier: string,
  relPath: string,
  sf: ts.SourceFile,
  violations: BoundaryViolation[],
): void {
  if (!PROTOCOL_TYPE_ONLY_DEPS.has(specifier)) return;
  const clause = node.importClause;
  if (!clause) {
    violations.push({
      code: "PROTOCOL_VALUE_IMPORT",
      message: `@adit/protocol may only use type-only imports from "${specifier}".`,
      line: getLine(sf, node.getStart(sf)),
      file: relPath,
    });
    return;
  }
  if (clause.isTypeOnly) return;

  if (clause.name || !clause.namedBindings) {
    violations.push({
      code: "PROTOCOL_VALUE_IMPORT",
      message: `@adit/protocol may only use type-only imports from "${specifier}".`,
      line: getLine(sf, node.getStart(sf)),
      file: relPath,
    });
    return;
  }

  if (ts.isNamespaceImport(clause.namedBindings)) {
    violations.push({
      code: "PROTOCOL_VALUE_IMPORT",
      message: `@adit/protocol may only use type-only namespace imports from "${specifier}".`,
      line: getLine(sf, node.getStart(sf)),
      file: relPath,
    });
    return;
  }

  const allTypeOnly = clause.namedBindings.elements.every((el) => el.isTypeOnly);
  if (!allTypeOnly) {
    violations.push({
      code: "PROTOCOL_VALUE_IMPORT",
      message: `@adit/protocol may only use type-only named imports from "${specifier}".`,
      line: getLine(sf, node.getStart(sf)),
      file: relPath,
    });
  }
}

function checkProtocolExport(
  node: ts.ExportDeclaration,
  relPath: string,
  sf: ts.SourceFile,
  violations: BoundaryViolation[],
): void {
  const specifier =
    node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)
      ? node.moduleSpecifier.text
      : undefined;

  if (specifier && PROTOCOL_TYPE_ONLY_DEPS.has(specifier) && !node.isTypeOnly) {
    const allTypeOnly =
      node.exportClause &&
      ts.isNamedExports(node.exportClause) &&
      node.exportClause.elements.every((el) => el.isTypeOnly);
    if (!allTypeOnly) {
      violations.push({
        code: "PROTOCOL_VALUE_IMPORT",
        message: `@adit/protocol may only use type-only re-exports from "${specifier}".`,
        line: getLine(sf, node.getStart(sf)),
        file: relPath,
      });
    }
  }

  if (node.exportClause && ts.isNamedExports(node.exportClause)) {
    for (const el of node.exportClause.elements) {
      const exportedName = el.name.text;
      if (PROTOCOL_FORBIDDEN_EXPORTS.has(exportedName)) {
        violations.push({
          code: "PROTOCOL_FORBIDDEN_EXPORT",
          message: `@adit/protocol must not export "${exportedName}".`,
          line: getLine(sf, el.getStart(sf)),
          file: relPath,
        });
      }
    }
  }
}

export function analyzeSourceFile(input: {
  readonly pkgName: PackageName;
  readonly relPath: string;
  readonly sourceText: string;
}): BoundaryViolation[] {
  const { pkgName, relPath, sourceText } = input;
  const normalizedPath = relPath.replaceAll("\\", "/");
  const sf = ts.createSourceFile(
    normalizedPath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const violations: BoundaryViolation[] = [];
  const isCore = CORE_PACKAGES.has(pkgName);
  const allowDoubleCast = DOUBLE_CAST_ALLOWLIST.has(normalizedPath);

  // Scan comments for forbidden suppression directives
  const lines = sourceText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i];
    if (lineText !== undefined && SUPPRESSION_REGEX.test(lineText)) {
      violations.push({
        code: "SUPPRESSION_COMMENT",
        message: `Forbidden suppression comment in "${normalizedPath}": ${lineText.trim()}`,
        line: i + 1,
        file: normalizedPath,
      });
    }
  }

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const specifier = node.moduleSpecifier.text;
      checkModuleSpecifier(pkgName, normalizedPath, specifier, sf, node.getStart(sf), violations);
      if (pkgName === "protocol") {
        checkProtocolImport(node, specifier, normalizedPath, sf, violations);
      }
    } else if (ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        checkModuleSpecifier(
          pkgName,
          normalizedPath,
          node.moduleSpecifier.text,
          sf,
          node.getStart(sf),
          violations,
        );
      }
      if (pkgName === "protocol") {
        checkProtocolExport(node, normalizedPath, sf, violations);
      }
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length >= 1
    ) {
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteral(arg)) {
        checkModuleSpecifier(pkgName, normalizedPath, arg.text, sf, arg.getStart(sf), violations);
        if (pkgName === "protocol" && PROTOCOL_TYPE_ONLY_DEPS.has(arg.text)) {
          violations.push({
            code: "PROTOCOL_VALUE_IMPORT",
            message: `@adit/protocol may not dynamically import "${arg.text}".`,
            line: getLine(sf, arg.getStart(sf)),
            file: normalizedPath,
          });
        }
      }
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      checkModuleSpecifier(
        pkgName,
        normalizedPath,
        node.argument.literal.text,
        sf,
        node.getStart(sf),
        violations,
      );
    }

    if (pkgName === "protocol") {
      if (
        (ts.isInterfaceDeclaration(node) ||
          ts.isTypeAliasDeclaration(node) ||
          ts.isFunctionDeclaration(node)) &&
        node.name &&
        PROTOCOL_FORBIDDEN_EXPORTS.has(node.name.text) &&
        node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
      ) {
        violations.push({
          code: "PROTOCOL_FORBIDDEN_EXPORT",
          message: `@adit/protocol must not export "${node.name.text}".`,
          line: getLine(sf, node.name.getStart(sf)),
          file: normalizedPath,
        });
      }
    }

    if (isCore) {
      if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
        violations.push({
          code: "CORE_CLASS_FORBIDDEN",
          message: `Classes are forbidden in "@adit/${pkgName}"; use plain data structs and TypedArrays.`,
          line: getLine(sf, node.getStart(sf)),
          file: normalizedPath,
        });
      }

      if (
        ts.isPropertyAccessExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "Math" &&
        node.name.text === "random"
      ) {
        violations.push({
          code: "CORE_FORBIDDEN_GLOBAL",
          message: `Math.random is forbidden in "@adit/${pkgName}"; use seeded Xoroshiro128**.`,
          line: getLine(sf, node.getStart(sf)),
          file: normalizedPath,
        });
      }

      if (
        ts.isElementAccessExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "Math" &&
        ts.isStringLiteral(node.argumentExpression) &&
        node.argumentExpression.text === "random"
      ) {
        violations.push({
          code: "CORE_FORBIDDEN_GLOBAL",
          message: `Math["random"] is forbidden in "@adit/${pkgName}"; use seeded Xoroshiro128**.`,
          line: getLine(sf, node.getStart(sf)),
          file: normalizedPath,
        });
      }

      if (
        ts.isIdentifier(node) &&
        FORBIDDEN_CORE_GLOBALS.has(node.text) &&
        !isPropertyOrBindingName(node)
      ) {
        violations.push({
          code: "CORE_FORBIDDEN_GLOBAL",
          message: `Global "${node.text}" is forbidden in "@adit/${pkgName}".`,
          line: getLine(sf, node.getStart(sf)),
          file: normalizedPath,
        });
      }
    }

    if (ts.isAsExpression(node) && !allowDoubleCast && isTypeEscapeAssertion(node)) {
      violations.push({
        code: "TYPE_ESCAPE_CAST",
        message: `Type-escape assertion ("as unknown" / "as any" / double-cast) is forbidden outside ${[...DOUBLE_CAST_ALLOWLIST].join(", ")}.`,
        line: getLine(sf, node.getStart(sf)),
        file: normalizedPath,
      });
    }

    ts.forEachChild(node, visit);
  };

  visit(sf);
  return violations;
}

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist") continue;
      results.push(...collectTsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      results.push(full);
    }
  }
  return results;
}

const REPO_ROOT = path.resolve(import.meta.dir, "..");
const PACKAGE_NAMES: readonly PackageName[] = [
  "raws",
  "sim-core",
  "civ-core",
  "protocol",
  "plugins-std",
  "client-sdl",
];

describe("workspace AST boundaries, determinism, and plain-data guardrails", () => {
  test("all files under pkg/* obey DAG, determinism, protocol seam, and plain-data rules", () => {
    const allViolations: BoundaryViolation[] = [];
    let scannedCount = 0;

    for (const pkgName of PACKAGE_NAMES) {
      const srcDir = path.join(REPO_ROOT, "pkg", pkgName, "src");
      let files: string[];
      try {
        files = collectTsFiles(srcDir);
      } catch {
        continue;
      }
      for (const file of files) {
        scannedCount++;
        const relPath = path.relative(REPO_ROOT, file).replaceAll("\\", "/");
        const sourceText = readFileSync(file, "utf8");
        allViolations.push(...analyzeSourceFile({ pkgName, relPath, sourceText }));
      }
    }

    expect(scannedCount).toBeGreaterThanOrEqual(6);
    if (allViolations.length > 0) {
      const formatted = allViolations
        .map((v) => `[${v.code}] ${v.file}:${v.line} — ${v.message}`)
        .join("\n");
      throw new Error(`Boundary violations detected:\n${formatted}`);
    }
    expect(allViolations).toEqual([]);
  });

  test("negative injection suite rejects illegal imports, globals, classes, casts, and suppressions", () => {
    const cases: ReadonlyArray<{
      readonly name: string;
      readonly pkgName: PackageName;
      readonly relPath: string;
      readonly sourceText: string;
      readonly expectedCode: ViolationCode;
    }> = [
      {
        name: "upward DAG import from raws to sim-core",
        pkgName: "raws",
        relPath: "pkg/raws/src/bad.ts",
        sourceText: `import { stepWorld } from "@adit/sim-core";\nexport const x = stepWorld;\n`,
        expectedCode: "DAG_FORBIDDEN_IMPORT",
      },
      {
        name: "deep subpath import",
        pkgName: "plugins-std",
        relPath: "pkg/plugins-std/src/bad.ts",
        sourceText: `import { foo } from "@adit/protocol/src/internal";\nexport const x = foo;\n`,
        expectedCode: "DAG_DEEP_SUBPATH",
      },
      {
        name: "cross-package relative import",
        pkgName: "client-sdl",
        relPath: "pkg/client-sdl/src/bad.ts",
        sourceText: `import { foo } from "../../sim-core/src/grid";\nexport const x = foo;\n`,
        expectedCode: "CROSS_PACKAGE_RELATIVE_IMPORT",
      },
      {
        name: "client-sdl importing sim-core",
        pkgName: "client-sdl",
        relPath: "pkg/client-sdl/src/bad2.ts",
        sourceText: `import { createWorld } from "@adit/sim-core";\nexport const x = createWorld;\n`,
        expectedCode: "DAG_FORBIDDEN_IMPORT",
      },
      {
        name: "protocol value import from sim-core",
        pkgName: "protocol",
        relPath: "pkg/protocol/src/bad.ts",
        sourceText: `import { stepWorld } from "@adit/sim-core";\nexport const x = stepWorld;\n`,
        expectedCode: "PROTOCOL_VALUE_IMPORT",
      },
      {
        name: "protocol re-exporting WorldState",
        pkgName: "protocol",
        relPath: "pkg/protocol/src/bad2.ts",
        sourceText: `export type { WorldState } from "@adit/sim-core";\n`,
        expectedCode: "PROTOCOL_FORBIDDEN_EXPORT",
      },
      {
        name: "Math.random in sim-core",
        pkgName: "sim-core",
        relPath: "pkg/sim-core/src/bad.ts",
        sourceText: `export const roll = () => Math.random();\n`,
        expectedCode: "CORE_FORBIDDEN_GLOBAL",
      },
      {
        name: "Date.now in civ-core",
        pkgName: "civ-core",
        relPath: "pkg/civ-core/src/bad.ts",
        sourceText: `export const now = () => Date.now();\n`,
        expectedCode: "CORE_FORBIDDEN_GLOBAL",
      },
      {
        name: "new Date() in sim-core",
        pkgName: "sim-core",
        relPath: "pkg/sim-core/src/bad2.ts",
        sourceText: `export const d = () => new Date();\n`,
        expectedCode: "CORE_FORBIDDEN_GLOBAL",
      },
      {
        name: "performance.now() in sim-core",
        pkgName: "sim-core",
        relPath: "pkg/sim-core/src/bad3.ts",
        sourceText: `export const p = () => performance.now();\n`,
        expectedCode: "CORE_FORBIDDEN_GLOBAL",
      },
      {
        name: "node:fs import in sim-core",
        pkgName: "sim-core",
        relPath: "pkg/sim-core/src/bad4.ts",
        sourceText: `import { readFileSync } from "node:fs";\nexport const r = readFileSync;\n`,
        expectedCode: "CORE_FORBIDDEN_MODULE",
      },
      {
        name: "class declaration in sim-core",
        pkgName: "sim-core",
        relPath: "pkg/sim-core/src/bad5.ts",
        sourceText: `export class Entity { id = 0; }\n`,
        expectedCode: "CORE_CLASS_FORBIDDEN",
      },
      {
        name: "double-cast escape hatch outside ffi.ts",
        pkgName: "sim-core",
        relPath: "pkg/sim-core/src/bad6.ts",
        sourceText: `export const bad = (x: string): number => (x as unknown) as number;\n`,
        expectedCode: "TYPE_ESCAPE_CAST",
      },
      {
        name: "@ts-ignore suppression comment",
        pkgName: "raws",
        relPath: "pkg/raws/src/bad2.ts",
        sourceText: `// @ts-ignore\nexport const x = 1;\n`,
        expectedCode: "SUPPRESSION_COMMENT",
      },
    ];

    for (const c of cases) {
      const violations = analyzeSourceFile({
        pkgName: c.pkgName,
        relPath: c.relPath,
        sourceText: c.sourceText,
      });
      const codes = violations.map((v) => v.code);
      expect(
        codes,
        `Expected ${c.expectedCode} for case "${c.name}", got [${codes.join(", ")}]`,
      ).toContain(c.expectedCode);
    }

    // Verify allowlisted ffi.ts permits double-cast in client-sdl
    const ffiCheck = analyzeSourceFile({
      pkgName: "client-sdl",
      relPath: "pkg/client-sdl/src/ffi.ts",
      sourceText: `export const ptrCast = (x: number): string => x as unknown as string;\n`,
    });
    expect(ffiCheck).toEqual([]);
  });
});
