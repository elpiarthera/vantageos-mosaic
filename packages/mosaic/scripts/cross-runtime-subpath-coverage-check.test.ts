import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

// Gate 4 must be FAIL-CLOSED: every input it cannot read is a non-zero exit (2) that names the
// input, distinct from exit 1 (a real coverage failure); and its default package root comes from
// the script's own location, never from the working directory.
const SCRIPT = join(import.meta.dirname, "cross-runtime-subpath-coverage-check.py");
const roots: string[] = [];
afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});

const EXPORT = (rt: string, cat: string) => ({
  types: `./dist/${rt}/${cat}.d.ts`,
  import: `./dist/${rt}/${cat}.js`,
});
const BODY = "export { a, b };\n//# sourceMappingURL=x.map ........................\n";

/**
 * A self-contained fake package: scripts/<copy of the script>, package.json, dist/, registry.yaml.
 * `reactJs` / `reactDts` replace the body of dist/react/forms.js / .d.ts. `reactCjs` adds a
 * `require` field to ./react/forms: a string is the body of dist/react/forms.cjs, `null` declares
 * the field with no file on disk.
 */
function fakePackage(
  opts: {
    registry?: string | null;
    breakPreact?: boolean;
    noCategories?: boolean;
    reactJs?: string;
    reactDts?: string;
    reactCjs?: string | null;
    /** Declares the bare runtime barrels ./react and ./preact; each string is the body of the
     * barrel's .js AND .d.ts. `reactBarrelCjs` adds a `require` field to ./react with that body. */
    barrels?: { react: string; preact: string; reactBarrelCjs?: string };
  } = {},
) {
  const root = mkdtempSync(join(tmpdir(), "gate4-"));
  roots.push(root);
  mkdirSync(join(root, "scripts"));
  mkdirSync(join(root, "src"));
  copyFileSync(SCRIPT, join(root, "scripts", "check.py"));
  const exports: Record<string, unknown> = { ".": { import: "./dist/index.js" } };
  if (!opts.noCategories) {
    exports["./forms"] = { import: "./dist/forms.js" };
    for (const rt of ["react", "preact"]) exports[`./${rt}/forms`] = EXPORT(rt, "forms");
    if (opts.reactCjs !== undefined) {
      exports["./react/forms"] = { ...EXPORT("react", "forms"), require: "./dist/react/forms.cjs" };
    }
  }
  if (opts.barrels) {
    for (const rt of ["react", "preact"] as const) {
      exports[`./${rt}`] = { types: `./dist/${rt}/index.d.ts`, import: `./dist/${rt}/index.js` };
    }
    if (opts.barrels.reactBarrelCjs !== undefined) {
      exports["./react"] = {
        types: "./dist/react/index.d.ts",
        import: "./dist/react/index.js",
        require: "./dist/react/index.cjs",
      };
    }
  }
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "fake", exports }));
  for (const rt of ["react", "preact"]) {
    mkdirSync(join(root, "dist", rt), { recursive: true });
    if (rt === "preact" && opts.breakPreact) continue;
    const react = rt === "react";
    writeFileSync(join(root, "dist", rt, "forms.js"), (react && opts.reactJs) || BODY);
    writeFileSync(join(root, "dist", rt, "forms.d.ts"), (react && opts.reactDts) || BODY);
    if (react && typeof opts.reactCjs === "string") {
      writeFileSync(join(root, "dist", rt, "forms.cjs"), opts.reactCjs);
    }
  }
  if (opts.barrels) {
    for (const rt of ["react", "preact"] as const) {
      const body = opts.barrels[rt];
      writeFileSync(join(root, "dist", rt, "index.js"), body);
      writeFileSync(join(root, "dist", rt, "index.d.ts"), body);
    }
    if (opts.barrels.reactBarrelCjs !== undefined) {
      writeFileSync(join(root, "dist", "react", "index.cjs"), opts.barrels.reactBarrelCjs);
    }
  }
  if (opts.registry !== null) {
    writeFileSync(
      join(root, "registry.yaml"),
      opts.registry ?? 'version: "1"\ncomponents:\n  - name: Input\n    category: forms\n',
    );
  }
  return root;
}

function run(args: string[], cwd: string, script = SCRIPT, env: NodeJS.ProcessEnv = {}) {
  const r = spawnSync("python3", [script, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

describe("Gate 4 script is fail-closed on unreadable input (exit 2, names the input)", () => {
  it("a non-existent --package-root exits 2 and names the path", () => {
    const r = run(["--package-root", "/nonexistent/pkg-root"], tmpdir());
    expect(r.status).toBe(2);
    expect(r.out).toContain("/nonexistent/pkg-root");
  });

  it("a directory without package.json exits 2 and names package.json", () => {
    const dir = mkdtempSync(join(tmpdir(), "gate4-empty-"));
    roots.push(dir);
    const r = run(["--package-root", dir], tmpdir());
    expect(r.status).toBe(2);
    expect(r.out).toContain("package.json");
  });

  it("an unparseable package.json exits 2 and names it (no traceback exit 1)", () => {
    const root = fakePackage();
    writeFileSync(join(root, "package.json"), "{ not json");
    const r = run(["--package-root", root], tmpdir());
    expect(r.status).toBe(2);
    expect(r.out).toContain("package.json");
  });

  it("a package with no bare category exports exits 2 instead of passing vacuously", () => {
    const root = fakePackage({ noCategories: true });
    const r = run(["--package-root", root], tmpdir());
    expect(r.status).toBe(2);
    expect(r.out.toLowerCase()).toContain("no bare");
  });

  it("a missing registry exits 2 unless the skip is explicit", () => {
    const root = fakePackage({ registry: null });
    expect(run(["--package-root", root], tmpdir()).status).toBe(2);
    expect(run(["--package-root", root, "--skip-registry-check"], tmpdir()).status).toBe(0);
  });

  it("an explicit --registry that does not exist exits 2 and names it", () => {
    const root = fakePackage();
    const r = run(["--package-root", root, "--registry", "/nope/registry.yaml"], tmpdir());
    expect(r.status).toBe(2);
    expect(r.out).toContain("/nope/registry.yaml");
  });

  it("the registry cross-check runs without PyYAML (built-in reader), and still fails on a gap", () => {
    const root = fakePackage({
      registry:
        'version: "1"\ncomponents:\n  - name: X\n    category: forms\n  - name: Y\n    category: ghosts\n',
    });
    const r = run(["--package-root", root], tmpdir());
    expect(r.status).toBe(1);
    expect(r.out).toContain("ghosts");
  });
});

describe("Gate 4 script without PyYAML (CI has none installed)", () => {
  it("still runs the registry cross-check through the built-in reader, and still fails on a gap", () => {
    const blocker = mkdtempSync(join(tmpdir(), "noyaml-"));
    roots.push(blocker);
    writeFileSync(join(blocker, "yaml.py"), 'raise ImportError("yaml blocked for this test")\n');
    const env = { PYTHONPATH: blocker };
    const ok = run(["--package-root", fakePackage()], tmpdir(), SCRIPT, env);
    expect(ok.status).toBe(0);
    const gap = fakePackage({
      registry: 'version: "1"\ncomponents:\n  - name: Y\n    category: ghosts\n',
    });
    const r = run(["--package-root", gap], tmpdir(), SCRIPT, env);
    expect(r.status).toBe(1);
    expect(r.out).toContain("ghosts");
    expect(r.out).not.toMatch(/skipping registry/i);
  });
});

describe("Gate 4 script: default package root follows the script, not the cwd", () => {
  it("run from a sub-directory with no arguments, it finds its own package and passes", () => {
    const root = fakePackage();
    const r = run([], join(root, "src"), join(root, "scripts", "check.py"));
    expect(r.status).toBe(0);
    expect(r.out).toContain("PASS");
    expect(r.out).toContain(root);
  });

  it("run from an unrelated directory it still checks its own package", () => {
    const root = fakePackage({ breakPreact: true });
    const r = run([], tmpdir(), join(root, "scripts", "check.py"));
    expect(r.status).toBe(1);
    expect(r.out).toContain("preact/forms");
  });
});

describe("Gate 4 script: exit codes stay distinct and the pass case holds (positive control)", () => {
  it("a complete package passes with exit 0", () => {
    expect(run(["--package-root", fakePackage()], tmpdir()).status).toBe(0);
  });
  it("a real coverage gap is exit 1, not 2", () => {
    expect(run(["--package-root", fakePackage({ breakPreact: true })], tmpdir()).status).toBe(1);
  });
});

// Eta (#76): a registry that yields ZERO categories was a silent PASS. Every probe below carries
// an unexported category ("zzzcat") the gate must catch: exit 2 when the registry cannot be read
// as a registry, exit 1 when it is readable and the category is a real gap. Each runs with
// PyYAML and with PyYAML blocked, and the status is the script's own (spawnSync, no pipe).
function blockedYamlEnv() {
  const blocker = mkdtempSync(join(tmpdir(), "noyaml-"));
  roots.push(blocker);
  writeFileSync(join(blocker, "yaml.py"), 'raise ImportError("yaml blocked for this test")\n');
  return { PYTHONPATH: blocker };
}

describe.each([
  ["with PyYAML", {} as NodeJS.ProcessEnv],
  ["without PyYAML", blockedYamlEnv()],
])("Gate 4 registry reading is fail-closed (%s)", (_label, env) => {
  const go = (registry: string) =>
    run(["--package-root", fakePackage({ registry })], tmpdir(), SCRIPT, env);

  it("probe a: an emptied registry file exits 2 and names the registry", () => {
    const r = go("");
    expect(r.status).toBe(2);
    expect(r.out).toContain("registry.yaml");
  });

  it("probe b: `components:` renamed to `items:` (unknown shape) exits 2", () => {
    const r = go('version: "1"\nitems:\n  - name: X\n    category: zzzcat\n');
    expect(r.status).toBe(2);
    expect(r.out).toContain("components");
  });

  it("probe c: a trailing # comment on the category line is read, so the gap is caught (exit 1)", () => {
    const r = go('version: "1"\ncomponents:\n  - name: X\n    category: zzzcat  # moved\n');
    expect(r.status).toBe(1);
    expect(r.out).toContain("zzzcat");
  });

  it("a `components:` list that parses to zero categories exits 2", () => {
    expect(go('version: "1"\ncomponents: []\n').status).toBe(2);
    expect(go('version: "1"\ncomponents:\n  - name: X\n').status).toBe(2);
  });

  it("flow-style components (a form the reader does not know) exit 2, never a pass", () => {
    expect(go('version: "1"\ncomponents: [{name: X, category: zzzcat}]\n').status).toBe(2);
  });

  it("a block-scalar category value is a form nobody reads: exit 2, never a bogus category", () => {
    const r = go('version: "1"\ncomponents:\n  - name: X\n    category: >-\n      zzzcat\n');
    expect(r.status).toBe(2);
  });

  it("positive control: comments and quotes in a readable registry pass", () => {
    const r = go(
      '# header\nversion: "1"\ncomponents:\n  # forms\n  - name: Input\n    category: "forms"  # ok\n  - name: Select\n    category: forms\n',
    );
    expect(r.status).toBe(0);
  });

  it("the real registry.yaml of this package is readable: a gap (1), never unreadable (2) or a pass (0)", () => {
    const real = join(import.meta.dirname, "..", "registry.yaml");
    const root = fakePackage();
    const r = run(["--package-root", root, "--registry", real], tmpdir(), SCRIPT, env);
    // the fake package only exports `forms`; the real registry declares more
    expect(r.status).toBe(1);
  });
});

describe("the two readers must agree", () => {
  it("with PyYAML present, a registry the built-in reader reads differently exits 2", () => {
    const registry =
      'version: "1"\ncomponents:\n  - name: X\n    category: forms\n  - name: Y\n    category: >-\n      ghosts\n';
    const r = run(["--package-root", fakePackage({ registry })], tmpdir());
    expect(r.status).toBe(2);
    expect(r.out.toLowerCase()).toContain("disagree");
  });

  it("with PyYAML present, a `category:` line inside a block scalar is a divergence (exit 2)", () => {
    // both readers succeed, but differently: the line reader sees `ghosts` inside the `notes: |`
    // block, PyYAML does not
    const registry =
      'version: "1"\ncomponents:\n  - name: X\n    category: forms\n    notes: |\n      category: ghosts\n';
    const r = run(["--package-root", fakePackage({ registry })], tmpdir());
    expect(r.status).toBe(2);
    expect(r.out.toLowerCase()).toContain("disagree");
    expect(r.out).toContain("ghosts");
  });
});

// Reviewer verdict on #73, hole 1: `export` text inside a STRING LITERAL counted as an export, so an
// entry whose only export was a string passed. One probe per literal form the scanner masks
// ('…', "…", `…`, and a template whose `${…}` holds the text), on the runtime entry and on the
// type entry; plus positive controls proving the scanner does not over-mask.
const PAD = "\n//# sourceMappingURL=forms.js.map ..............................\n";
const go = (opts: Parameters<typeof fakePackage>[0]) =>
  run(["--package-root", fakePackage(opts), "--skip-registry-check"], tmpdir());
const go2 = (root: string) => run(["--package-root", root, "--skip-registry-check"], tmpdir());

describe("Gate 4 masks string literals: export text inside a string is not an export", () => {
  it.each([
    ["single quotes", "const s = 'export const X = 1';"],
    ["double quotes", 'const s = "export const X = 1";'],
    ["template literal", "const s = `export const X = 1`;"],
    ["template expression", "const s = `a ${`export const X = 1`} b`;"],
    ["escaped quote kept inside the string", 'const s = "a \\" export { X }";'],
  ])("%s on the runtime entry: exports-zero-symbols, naming the entry (exit 1)", (_l, body) => {
    const r = go({ reactJs: `${body}${PAD}` });
    expect(r.status).toBe(1);
    expect(r.out).toContain("exports-zero-symbols (./dist/react/forms.js)");
  });

  it("a string on the type entry: exports-zero-symbols naming the .d.ts (exit 1)", () => {
    const r = go({ reactDts: `declare const s: "export declare const X: number";${PAD}` });
    expect(r.status).toBe(1);
    expect(r.out).toContain("exports-zero-symbols (./dist/react/forms.d.ts)");
  });

  it.each([
    ["a `//` inside a string is not a comment", 'const u = "http://x"; export { a };'],
    ["a quote inside a comment is not a string", "// it's\nexport { a };"],
    ["a quote inside a block comment", "/* don't */ export { a };"],
    ["a quote inside a regex literal", "const r = /'/g; export { a };"],
    ["a comment opener inside a string", 'const s = "/*"; export { a }; const t = "*/";'],
    ["a string export name", 'export { a as "b c" };'],
    ["minified ESM", "var a=1;export{a as b};"],
    ["minified type-only export", "export type{T};"],
    ["export after a template with an expression", "const s = `${a}`; export { a };"],
  ])("positive control — %s: pass (exit 0)", (_l, body) => {
    const r = go({ reactJs: `${body}${PAD}` });
    expect(r.out).not.toContain("exports-zero-symbols");
    expect(r.status).toBe(0);
  });
});

// Reviewer verdict on #73, hole 2: the `require` (.cjs) entry was never checked. The recognised
// CommonJS forms are the ones tsup emits in this package's dist/**/*.cjs (see the docstring of
// count_exported_symbols): `exports.NAME = …` and `Object.defineProperty(exports, "NAME", …)`.
const CJS = (body: string) =>
  `"use client";\n'use strict';\n\n${body}\n//# sourceMappingURL=forms.cjs.map\n`;

describe("Gate 4 checks the CommonJS (require) entry of each runtime subpath", () => {
  it("a declared require entry with no file is cjs-file-not-found, naming it (exit 1)", () => {
    const r = go({ reactCjs: null });
    expect(r.status).toBe(1);
    expect(r.out).toContain("cjs-file-not-found (./dist/react/forms.cjs)");
  });

  it.each([
    ["only a directive and a comment", "// exports.X = X;"],
    [
      "only the __esModule marker",
      "Object.defineProperty(exports, '__esModule', { value: true });",
    ],
    ["export text inside a string", 'const s = "exports.X = X;";'],
    ["export text inside a template", "const s = `exports.X = ${X}`;"],
    ["a comparison, not an assignment", "if (exports.X == null) {}"],
    [
      "esbuild's native form (not emitted here, unknown: fail closed)",
      "module.exports = __toCommonJS(x_exports);",
    ],
  ])("%s: cjs-exports-zero-symbols, naming the entry (exit 1)", (_l, body) => {
    const r = go({ reactCjs: CJS(body) });
    expect(r.status).toBe(1);
    expect(r.out).toContain("cjs-exports-zero-symbols (./dist/react/forms.cjs)");
  });

  it.each([
    ["exports.NAME = NAME", "function Input() {}\nexports.Input = Input;"],
    [
      'Object.defineProperty(exports, "NAME", getter)',
      'Object.defineProperty(exports, "ThemeError", {\n  enumerable: true,\n  get: function () { return t.ThemeError; }\n});',
    ],
    ["minified exports.NAME=", "var a=1;exports.a=a;"],
  ])("positive control — %s: pass (exit 0)", (_l, body) => {
    const r = go({ reactCjs: CJS(body) });
    expect(r.out).not.toContain("cjs-");
    expect(r.status).toBe(0);
  });

  it("an entry with no require field is not asked for one (pass, exit 0)", () => {
    expect(go({}).status).toBe(0);
  });
});

// Eta's consumer probe on #77: `./react` and `./preact` shipped as `export {};` skeletons, and Gate 4
// excluded both keys, so a consumer importing `@vantageos/mosaic/react` got 0 exports with every
// gate green. The bare runtime barrels go through the same check_file as a category subpath.
const EMPTY_BARREL = `export {};${PAD}`;
const FULL_BARREL = `export * from "./forms.js";${PAD}`;

describe("Gate 4 checks the bare runtime barrels ./react and ./preact", () => {
  it("an empty ./react barrel (`export {};`) is exit 1, naming ./react and its file", () => {
    const r = go({ barrels: { react: EMPTY_BARREL, preact: FULL_BARREL } });
    expect(r.status).toBe(1);
    expect(r.out).toContain("./react ");
    expect(r.out).toContain("exports-zero-symbols (./dist/react/index.js)");
    expect(r.out).not.toContain("./preact ");
  });

  it("an empty ./preact barrel (`export {};`) is exit 1, naming ./preact and its file", () => {
    const r = go({ barrels: { react: FULL_BARREL, preact: EMPTY_BARREL } });
    expect(r.status).toBe(1);
    expect(r.out).toContain("./preact ");
    expect(r.out).toContain("exports-zero-symbols (./dist/preact/index.js)");
  });

  it("an empty CommonJS entry of ./react is exit 1, naming the .cjs", () => {
    const r = go({
      barrels: { react: FULL_BARREL, preact: FULL_BARREL, reactBarrelCjs: CJS("// nothing") },
    });
    expect(r.status).toBe(1);
    expect(r.out).toContain("cjs-exports-zero-symbols (./dist/react/index.cjs)");
  });

  it("positive control — populated barrels pass, and ./react is not graded as a category", () => {
    const r = go({
      barrels: {
        react: FULL_BARREL,
        preact: FULL_BARREL,
        reactBarrelCjs: CJS("function Input() {}\nexports.Input = Input;"),
      },
    });
    expect(r.out).not.toContain("./react/react");
    expect(r.out).not.toContain("./preact/preact");
    expect(r.status).toBe(0);
  });
});

// Eta's correction on #117: with no built dist at all (the build never ran), Gate 4 exited 1 with
// every entry named `file-not-found`, the code of a real coverage gap. An unbuilt tree is an input
// the gate could not read: exit 2 naming the dist path. One built file missing among present ones
// is a per-entry finding of a build that did run: exit 1 naming the entry.
describe("Gate 4: an unbuilt tree is unreadable (exit 2), one missing built file is a gap (exit 1)", () => {
  it("no dist directory at all exits 2 and names the dist path", () => {
    const root = realpathSync(fakePackage());
    rmSync(join(root, "dist"), { recursive: true, force: true });
    const r = go2(root);
    expect(r.status).toBe(2);
    expect(r.out).toContain(join(root, "dist"));
    expect(r.out).not.toContain("file-not-found");
  });

  it("a dist directory holding none of the declared built files exits 2 and names it", () => {
    const root = realpathSync(fakePackage());
    rmSync(join(root, "dist"), { recursive: true, force: true });
    mkdirSync(join(root, "dist", "react"), { recursive: true });
    const r = go2(root);
    expect(r.status).toBe(2);
    expect(r.out).toContain(join(root, "dist"));
  });

  it("one built file missing among present ones is exit 1, naming that entry only", () => {
    const root = realpathSync(fakePackage());
    rmSync(join(root, "dist", "preact", "forms.js"));
    const r = go2(root);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/\.\/preact\/forms\s+— file-not-found/);
    expect(r.out).not.toMatch(/\.\/react\/forms\s+—/);
  });

  it("positive control — an intact fixture passes with exit 0", () => {
    const r = go2(realpathSync(fakePackage()));
    expect(r.status).toBe(0);
    expect(r.out).toContain("PASS");
  });
});
