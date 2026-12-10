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
// PEER-FREE CONTRACT. Some keys promise to load with nothing but their runtime: the README
// "Surface" table says `@vantageos/mosaic/react` "needs only react + react-dom" and
// `@vantageos/mosaic/preact` "needs only preact", and the root `.` is the React back-compat
// barrel. That promise is read from ONE place: the `vantageos.peerFree` field of the PACKED
// package.json, `{ "<exports key>": ["<the only peers it may load>", ...] }`. Why there and not a
// list in this file or a parse of the README table: it ships in the very tarball this probe
// imports, next to the `exports` and `peerDependencies` it is checked against, so one JSON read
// sees all three; the README Surface table names the field, so a reader who changes the promise
// finds where the gate reads it. A second, hand-typed list here could drift from it silently.
// For every contract key, in every consumer:
//   - its derived peers must be a subset of its contract peers; any other peer fails, naming the
//     key and the peer (a peer-free entry that starts importing react-hook-form fails here);
//   - when every contract peer is installed in this consumer, the key MUST load with at least one
//     export: a refusal fails, naming the key and the module the refusal names. A key asserted
//     this way is "load-asserted" in this consumer.
// Fail closed: a missing or malformed field, an empty contract, a contract key absent from the
// exports map or without a JS import target, or a contract peer that is not a declared peer
// fails the probe by name (exit 12). It never passes vacuously.
//
// Usage: node exports-probe.mjs [--expect-all-load] [--missing-out <file>]
//                               [--peer-free-out <file>]
//        node exports-probe.mjs --peer-free-coverage <file>
//   --missing-out    writes "<peer>@<declared range>" for every absent peer some key needs, one per
//                    line, so the driver can install exactly those in a second consumer.
//   --expect-all-load  every JS key must load (the with-peers consumer): a refusal fails.
//   --peer-free-out  appends every contract key load-asserted in this consumer, one per line; a
//                    run that load-asserts no contract key fails (the consumer proves nothing).
//   --peer-free-coverage  reads the keys the consumers appended and fails, naming each contract
//                    key no peer-free consumer load-asserted (run last, in any consumer).
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const expectAllLoad = args.includes("--expect-all-load");
const missingOutIdx = args.indexOf("--missing-out");
const missingOut = missingOutIdx >= 0 ? args[missingOutIdx + 1] : null;
const peerFreeOutIdx = args.indexOf("--peer-free-out");
const peerFreeOut = peerFreeOutIdx >= 0 ? args[peerFreeOutIdx + 1] : null;
const coverageIdx = args.indexOf("--peer-free-coverage");
const coverageIn = coverageIdx >= 0 ? args[coverageIdx + 1] : null;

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

// --- Peer-free contract: read from the packed package.json `vantageos.peerFree`, fail closed. ---
const CONTRACT_FIELD = "vantageos.peerFree";
function contractFail(reason) {
  console.error(
    `FAIL: Gate 2 peer-free contract (${PKG} package.json ${CONTRACT_FIELD}): ${reason}`,
  );
  process.exit(12);
}
const peerFree = manifest.vantageos?.peerFree;
if (!peerFree || typeof peerFree !== "object" || Array.isArray(peerFree)) {
  contractFail("field missing or not an object { <exports key>: [<peers>] }");
}
if (Object.keys(peerFree).length === 0) contractFail("empty: no key carries the contract");
for (const [key, allowed] of Object.entries(peerFree)) {
  if (!Object.hasOwn(exportsMap, key)) contractFail(`${key} is not a key of the exports map`);
  if (
    !Array.isArray(allowed) ||
    allowed.length === 0 ||
    allowed.some((p) => typeof p !== "string")
  ) {
    contractFail(`${key}: value must be a non-empty array of peer names`);
  }
  const undeclaredPeer = allowed.find((p) => !Object.hasOwn(peers, p));
  if (undeclaredPeer) contractFail(`${key}: ${undeclaredPeer} is not in peerDependencies`);
}

if (coverageIn) {
  if (!existsSync(coverageIn)) contractFail(`coverage file ${coverageIn} not found`);
  const asserted = new Set(
    readFileSync(coverageIn, "utf8")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean),
  );
  const uncovered = Object.keys(peerFree).filter((k) => !asserted.has(k));
  if (uncovered.length) {
    contractFail(
      `no peer-free consumer load-asserted ${uncovered.join(", ")} (asserted: ${[...asserted].join(", ") || "none"})`,
    );
  }
  console.log(
    `PASS: Gate 2 peer-free contract — every ${CONTRACT_FIELD} key loaded in a consumer holding only its contract peers: ${Object.keys(peerFree).join(", ")}`,
  );
  process.exit(0);
}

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
const peerFreeAsserted = [];

for (const [key, entry] of Object.entries(exportsMap)) {
  const target = importTarget(entry);
  if (!target) {
    failures.push(`${key}: no import/module/default target in the exports map`);
    rows.push({ key, outcome: "FAIL", detail: "no import target" });
    continue;
  }
  if (!JS_EXT.test(target) && Object.hasOwn(peerFree, key)) {
    failures.push(`${key}: peer-free contract key has a non-JS target ${target}`);
    rows.push({ key, outcome: "FAIL", detail: `peer-free contract on non-JS ${target}` });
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

  const contract = Object.hasOwn(peerFree, key) ? peerFree[key] : null;
  if (contract) {
    const beyond = [...needs].filter((p) => !contract.includes(p)).sort();
    if (beyond.length) {
      failures.push(
        `${key}: peer-free contract (${CONTRACT_FIELD}) allows only ${contract.join(", ")}, but its built entry imports ${beyond.join(", ")}`,
      );
      rows.push({
        key,
        outcome: "FAIL",
        detail: `peer-free contract broken: needs ${beyond.join(", ")}`,
        needs: needsText,
      });
      continue;
    }
  }
  const peerFreeHere = contract?.every((p) => installed(p)) === true;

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
        peerFreeHere
          ? `${key}: peer-free contract (${CONTRACT_FIELD}) broken — refused with only ${contract.join(", ")} installed: ${String(error?.message ?? error).split("\n")[0]}`
          : `${key}: import threw with every needed peer installed: ${error?.message ?? error}`,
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
    if (peerFreeHere) peerFreeAsserted.push(key);
    rows.push({
      key,
      outcome: peerFreeHere && peerFreeOut ? "loaded (peer-free contract)" : "loaded",
      needs: needsText,
      count,
    });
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

if (peerFreeOut) {
  if (peerFreeAsserted.length === 0) {
    failures.push(
      `peer-free contract: no ${CONTRACT_FIELD} key has all its contract peers installed in this consumer, so it proves nothing`,
    );
  } else {
    appendFileSync(peerFreeOut, `${peerFreeAsserted.join("\n")}\n`);
    console.log(`peer-free contract load-asserted here: ${peerFreeAsserted.join(", ")}`);
  }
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
