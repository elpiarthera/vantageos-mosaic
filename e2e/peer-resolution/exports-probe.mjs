// Gate 2 — every-exports-key probe. Runs inside an isolated consumer where the PACKED
// @vantageos/mosaic tarball is installed (run-smoke.sh), never against the monorepo tree.
//
// For EVERY key of the packed package.json "exports" map:
//   - a key whose target is not a JS file (./registry.yaml, ./server/config-view.html) is skipped,
//     and the skip is printed with its reason;
//   - a JS key's optional peers are DERIVED from its built ESM entry: the bare specifiers it
//     imports statically, reduced to package names, kept when package.json declares them in
//     peerDependencies. A specifier that is neither a dependency nor a peer fails the probe.
//   - if every peer the entry needs is installed in this consumer, `import()` MUST succeed and the
//     module namespace MUST hold at least one export (an `export {};` barrel fails, by name);
//   - if a needed peer is absent, `import()` MUST be refused with ERR_MODULE_NOT_FOUND naming one
//     of the absent peers (a load without the peer means the derivation or the optionality is
//     wrong, and fails too).
// Installed = node_modules/<peer>/package.json exists in this consumer (derived, never typed).
//
// Usage: node exports-probe.mjs [--expect-all-load] [--missing-out <file>]
//   --missing-out    writes "<peer>@<declared range>" for every absent peer some key needs, one per
//                    line, so the driver can install exactly those in a second consumer.
//   --expect-all-load  every JS key must load (the with-peers consumer): a refusal fails.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const expectAllLoad = args.includes("--expect-all-load");
const missingOutIdx = args.indexOf("--missing-out");
const missingOut = missingOutIdx >= 0 ? args[missingOutIdx + 1] : null;

const PKG = "@vantageos/mosaic";
const pkgDir = join(process.cwd(), "node_modules", ...PKG.split("/"));
const manifest = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
const exportsMap = manifest.exports;
if (!exportsMap || typeof exportsMap !== "object" || Object.keys(exportsMap).length === 0) {
  console.error(`FAIL: ${PKG} package.json has no readable "exports" map`);
  process.exit(10);
}
const peers = manifest.peerDependencies ?? {};
const deps = manifest.dependencies ?? {};

const JS_EXT = /\.(m?js|cjs)$/;
/** The file a consumer's `import` resolves for an exports entry (import > module > default). */
function importTarget(entry) {
  if (typeof entry === "string") return entry;
  for (const cond of ["import", "module", "default"]) {
    if (typeof entry?.[cond] === "string") return entry[cond];
  }
  return null;
}

/** `react/jsx-runtime` -> `react`, `@scope/pkg/sub` -> `@scope/pkg`. */
function packageName(spec) {
  const parts = spec.split("/");
  return spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

// Static module specifiers of a built (bundled) ESM entry: `import … from "x"`, `import "x"`,
// `export … from "x"`. Dynamic `import("x")` is lazy and does not gate loading: not collected.
const STATIC_SPEC = /(?:^|[;\n}])\s*(?:import|export)\s*(?:[^"';]*?\s*from\s*)?["']([^"']+)["']/g;
function staticBareSpecifiers(file) {
  const code = readFileSync(file, "utf8");
  const out = new Set();
  for (const m of code.matchAll(STATIC_SPEC)) {
    const spec = m[1];
    if (spec.startsWith(".") || spec.startsWith("/") || spec.startsWith("node:")) continue;
    out.add(spec);
  }
  return out;
}

const installed = (name) => existsSync(join(process.cwd(), "node_modules", name, "package.json"));

const rows = [];
const failures = [];
const absentNeeded = new Set();

for (const [key, entry] of Object.entries(exportsMap)) {
  const target = importTarget(entry);
  if (!target) {
    failures.push(`${key}: no import/module/default target in the exports map`);
    rows.push({ key, outcome: "FAIL", detail: "no import target" });
    continue;
  }
  if (!JS_EXT.test(target)) {
    const ext = target.slice(target.lastIndexOf("."));
    rows.push({
      key,
      outcome: "skipped",
      detail: `non-JS target ${target} (${ext}), not importable`,
    });
    continue;
  }
  const file = join(pkgDir, target);
  if (!existsSync(file)) {
    failures.push(`${key}: target ${target} is not in the packed tarball`);
    rows.push({ key, outcome: "FAIL", detail: `missing file ${target}` });
    continue;
  }

  const needs = new Set();
  let undeclared = null;
  for (const spec of staticBareSpecifiers(file)) {
    const name = packageName(spec);
    if (name === PKG) continue;
    if (Object.hasOwn(peers, name)) needs.add(name);
    else if (!Object.hasOwn(deps, name)) undeclared = `${spec} (neither a dependency nor a peer)`;
  }
  if (undeclared) {
    failures.push(`${key}: imports ${undeclared}`);
    rows.push({ key, outcome: "FAIL", detail: `undeclared import ${undeclared}` });
    continue;
  }
  const absent = [...needs].filter((p) => !installed(p)).sort();
  const needsText = needs.size ? [...needs].sort().join(", ") : "-";
  const specifier = key === "." ? PKG : `${PKG}${key.slice(1)}`;

  let ns = null;
  let error = null;
  try {
    ns = await import(specifier);
  } catch (e) {
    error = e;
  }

  if (absent.length === 0) {
    if (error) {
      failures.push(
        `${key}: import threw with every needed peer installed: ${error?.message ?? error}`,
      );
      rows.push({
        key,
        outcome: "FAIL",
        detail: `threw: ${String(error?.message ?? error).split("\n")[0]}`,
        needs: needsText,
      });
      continue;
    }
    const count = Object.keys(ns).length;
    if (count === 0) {
      failures.push(`${key}: loaded with 0 exports (empty entry)`);
      rows.push({ key, outcome: "FAIL", detail: "loaded, 0 exports", needs: needsText, count });
      continue;
    }
    rows.push({ key, outcome: "loaded", needs: needsText, count });
    continue;
  }

  for (const p of absent) absentNeeded.add(p);
  if (expectAllLoad) {
    failures.push(`${key}: needs ${absent.join(", ")}, absent from the with-peers consumer`);
    rows.push({
      key,
      outcome: "FAIL",
      detail: `peer absent: ${absent.join(", ")}`,
      needs: needsText,
    });
    continue;
  }
  if (!error) {
    failures.push(
      `${key}: loaded although its peer ${absent.join(", ")} is absent (optionality broken)`,
    );
    rows.push({
      key,
      outcome: "FAIL",
      detail: `loaded without ${absent.join(", ")}`,
      needs: needsText,
    });
    continue;
  }
  const msg = String(error?.message ?? error);
  const named = absent.find((p) => msg.includes(`'${p}'`) || msg.includes(`'${p}/`));
  if (error?.code !== "ERR_MODULE_NOT_FOUND" || !named) {
    failures.push(
      `${key}: refused for a reason other than its absent peer ${absent.join(", ")}: ${msg.split("\n")[0]}`,
    );
    rows.push({
      key,
      outcome: "FAIL",
      detail: `wrong refusal: ${msg.split("\n")[0]}`,
      needs: needsText,
    });
    continue;
  }
  rows.push({
    key,
    outcome: "refused-without-peer",
    detail: `ERR_MODULE_NOT_FOUND '${named}'`,
    needs: needsText,
  });
}

const jsKeys = rows.filter((r) => r.outcome !== "skipped").length;
console.log(
  `Gate 2 exports probe — ${Object.keys(exportsMap).length} exports keys, ${jsKeys} JS entries`,
);
console.log("key | outcome | optional peers needed (derived) | exports | detail");
for (const r of rows) {
  console.log(
    `${r.key} | ${r.outcome} | ${r.needs ?? "-"} | ${r.count ?? "-"} | ${r.detail ?? ""}`,
  );
}

if (missingOut) {
  const lines = [...absentNeeded].sort().map((p) => `${p}@${peers[p]}`);
  writeFileSync(missingOut, lines.length ? `${lines.join("\n")}\n` : "");
}

if (failures.length) {
  console.error(`FAIL: Gate 2 exports probe — ${failures.length} key(s):`);
  for (const f of failures) console.error(`  ${f}`);
  process.exit(11);
}
console.log(
  `PASS: Gate 2 exports probe${expectAllLoad ? " (with peers)" : ""} — every JS exports key ${
    expectAllLoad ? "loads" : "loads or is refused for its absent optional peer"
  } with at least one export`,
);
