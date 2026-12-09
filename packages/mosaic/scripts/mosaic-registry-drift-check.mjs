#!/usr/bin/env node
/**
 * mosaic-registry-drift-check
 *
 * Enforces Pattern 3 (YAML registry ↔ filesystem ↔ i18n locales coherence).
 * Algorithm (per spec §4 Pattern 3):
 *   1. Parse registry.yaml → extract version (with its line), names, zodExports, i18nKeys.
 *   2. Walk src/components/{category}/*.schema.ts → extract exported const names.
 *   3. Diff names ↔ filesystem (both directions).
 *   4. For each component, verify the declared zodExport symbol is exported.
 *   5. Verify every i18nKey is present in both en.json and fr.json (from mosaic-i18n).
 *   6. Verify registry.yaml `version` equals package.json `version` (the registry ships in the
 *      tarball and is exported as `./registry.yaml`; a hand-typed version drifts — a missing
 *      one fails too, never skipped). The message names the line the `version` key is on, or
 *      the file alone when the key is absent.
 *
 * Exit codes — three states:
 *   0  clean: every input was read and no mismatch was found.
 *   1  drift: every input was read and at least one mismatch was found, each printed as
 *      `<file>:<line>: <what>` (or `<file>: <what>` when no line applies).
 *   2  could not judge: an input could not be read, printed as
 *      `registry-drift: COULD-NOT-JUDGE — <file>: <reason>`. Never reported as a drift, never an
 *      uncaught exception (any unexpected error is caught and named the same way).
 *
 * Input census — every filesystem read the script makes, and its failure mode:
 *   - <pkg>/registry.yaml (existsSync + readFileSync): missing or unreadable → exit 2.
 *   - <pkg>/package.json (readFileSync + JSON.parse): missing, unreadable, invalid JSON, or no
 *     non-empty string "version" → exit 2.
 *   - <pkg>/src/components (existsSync + readdirSync, recursive): missing or unreadable → exit 2.
 *   - every entry under src/components (statSync): unreadable → exit 2.
 *   - each registered schema path (existsSync): ABSENT is a drift → exit 1 (the registry names a
 *     file that does not exist — that is the mismatch this check exists to find).
 *   - each registered schema file that exists (readFileSync): unreadable → exit 2.
 *   - <repo>/packages/mosaic-i18n/src/locales/en.json and fr.json (existsSync + readFileSync +
 *     JSON.parse): missing, unreadable or invalid JSON → exit 2.
 *
 * Options:
 *   --package-root <dir>  the mosaic package directory (default: this script's parent). The repo
 *                         root is taken two levels above it. Used by the tests to point the check
 *                         at a fixture tree; CI runs it with no argument.
 *
 * No external YAML dep — we ship a minimal parser sufficient for our
 * well-known shape (version, components[]). Keeps install footprint small.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

/* ------------------------------ Could not judge ------------------------------ */
class CouldNotJudge extends Error {
  constructor(file, reason) {
    super(`${file}: ${reason}`);
    this.file = file;
    this.reason = reason;
  }
}

function couldNotJudgeExit(file, reason) {
  console.error(`registry-drift: COULD-NOT-JUDGE — ${file}: ${reason}`);
  process.exit(2);
}

function parseArgs(argv) {
  let pkgRoot = resolve(__dirname, "..");
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--package-root") {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new CouldNotJudge("arguments", "--package-root needs a directory");
      }
      pkgRoot = resolve(value);
      i++;
    } else {
      throw new CouldNotJudge("arguments", `unknown argument "${arg}"`);
    }
  }
  return pkgRoot;
}

/* ------------------------------ YAML parse ------------------------------ */
/**
 * Minimal YAML loader for the registry shape:
 *   version: "x"
 *   components:
 *     - name: X
 *       category: y
 *       schema: path
 *       i18nKeys: ["a", "b"]
 *       zodExport: Z
 *
 * `versionLine` is the 1-based line of the top-level `version:` key, or null when absent.
 */
function parseRegistry(src) {
  const lines = src.split(/\r?\n/);
  const registry = { version: null, versionLine: null, components: [] };
  let current = null;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.replace(/#.*$/, "").trimEnd();
    if (!line.trim()) continue;
    const topMatch = line.match(/^(version|components):\s*(.*)$/);
    if (topMatch) {
      if (topMatch[1] === "version") {
        registry.version = topMatch[2].replace(/^["']|["']$/g, "").trim() || null;
        registry.versionLine = i + 1;
      }
      continue;
    }
    const itemStart = line.match(/^\s*-\s*name:\s*(.+)$/);
    if (itemStart) {
      current = {
        name: itemStart[1].trim().replace(/^["']|["']$/g, ""),
        line: i + 1,
      };
      registry.components.push(current);
      continue;
    }
    if (!current) continue;
    const kv = line.match(/^\s+([A-Za-z0-9_]+):\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1];
    const value = kv[2].trim();
    if (key === "i18nKeys") {
      const arr = value.match(/^\[(.*)\]$/);
      if (arr) {
        current.i18nKeys = arr[1]
          .split(",")
          .map((s) => s.trim().replace(/^["']|["']$/g, ""))
          .filter(Boolean);
      } else {
        current.i18nKeys = [];
      }
    } else {
      current[key] = value.replace(/^["']|["']$/g, "");
    }
  }
  return registry;
}

/* ------------------------------ Locales ------------------------------ */
function flattenKeys(obj, prefix = "") {
  const keys = new Set();
  if (obj === null || typeof obj !== "object") return keys;
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const nested of flattenKeys(v, path)) keys.add(nested);
    } else {
      keys.add(path);
    }
  }
  return keys;
}

/* ------------------------------ Main ------------------------------ */
function main(argv) {
  const PKG_ROOT = parseArgs(argv);
  const REPO_ROOT = resolve(PKG_ROOT, "..", "..");
  const REGISTRY_PATH = join(PKG_ROOT, "registry.yaml");
  const PKG_JSON = join(PKG_ROOT, "package.json");
  const COMPONENTS_DIR = join(PKG_ROOT, "src", "components");
  const EN_LOCALE = join(REPO_ROOT, "packages", "mosaic-i18n", "src", "locales", "en.json");
  const FR_LOCALE = join(REPO_ROOT, "packages", "mosaic-i18n", "src", "locales", "fr.json");

  const errors = [];
  const rel = (p) => relative(REPO_ROOT, p);
  const fail = (msg) => errors.push(msg);
  const REGISTRY = rel(REGISTRY_PATH);

  /** Every read goes through here: a missing or unreadable input is a named exit 2. */
  function readText(path) {
    if (!existsSync(path)) throw new CouldNotJudge(rel(path), "not found");
    try {
      return readFileSync(path, "utf8");
    } catch (err) {
      throw new CouldNotJudge(rel(path), `unreadable (${err.code ?? err.message})`);
    }
  }

  function readJson(path) {
    const src = readText(path);
    try {
      return JSON.parse(src);
    } catch (err) {
      throw new CouldNotJudge(rel(path), `invalid JSON (${err.message})`);
    }
  }

  function walkSchemaFiles(dir) {
    let entries;
    try {
      entries = readdirSync(dir);
    } catch (err) {
      throw new CouldNotJudge(rel(dir), `unreadable directory (${err.code ?? err.message})`);
    }
    const out = [];
    for (const entry of entries) {
      const full = join(dir, entry);
      let s;
      try {
        s = statSync(full);
      } catch (err) {
        throw new CouldNotJudge(rel(full), `cannot stat (${err.code ?? err.message})`);
      }
      if (s.isDirectory()) {
        out.push(...walkSchemaFiles(full));
      } else if (entry.endsWith(".schema.ts")) {
        out.push(full);
      }
    }
    return out;
  }

  function extractExports(filePath) {
    const src = readText(filePath);
    const names = new Set();
    const re = /export\s+(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g;
    for (const match of src.matchAll(re)) {
      names.add(match[1]);
    }
    return names;
  }

  // Inputs that must all be readable before anything is judged.
  const registry = parseRegistry(readText(REGISTRY_PATH));
  const pkgVersion = readJson(PKG_JSON).version;
  if (typeof pkgVersion !== "string" || pkgVersion === "") {
    throw new CouldNotJudge(rel(PKG_JSON), 'no non-empty string "version"');
  }
  if (!existsSync(COMPONENTS_DIR)) throw new CouldNotJudge(rel(COMPONENTS_DIR), "not found");
  const enKeys = flattenKeys(readJson(EN_LOCALE));
  const frKeys = flattenKeys(readJson(FR_LOCALE));

  // 6. version: anchored on the line of the `version` key, or the file alone when absent.
  if (registry.version === null) {
    const where =
      registry.versionLine === null
        ? `${REGISTRY}: no top-level "version" key`
        : `${REGISTRY}:${registry.versionLine}: "version" key has no value`;
    fail(`${where} (expected "${pkgVersion}" from ${rel(PKG_JSON)})`);
  } else if (registry.version !== pkgVersion) {
    fail(
      `${REGISTRY}:${registry.versionLine}: version "${registry.version}" differs from ${rel(PKG_JSON)} "${pkgVersion}"`,
    );
  }

  // Filesystem schema files
  const schemaFiles = walkSchemaFiles(COMPONENTS_DIR);
  const schemaFileByExpected = new Map();
  for (const c of registry.components) {
    if (!c.schema) {
      fail(`${REGISTRY}:${c.line}: missing 'schema' for ${c.name}`);
      continue;
    }
    schemaFileByExpected.set(resolve(PKG_ROOT, c.schema), c);
  }

  // 3a. registered → filesystem (an absent registered file is a drift, exit 1)
  for (const [expected, c] of schemaFileByExpected) {
    if (!existsSync(expected)) {
      fail(`${REGISTRY}:${c.line}: ${c.name} not found at expected path ${rel(expected)}`);
    }
  }
  // 3b. filesystem → registered
  for (const f of schemaFiles) {
    if (!schemaFileByExpected.has(f)) {
      fail(`${rel(f)}: schema.ts exists but not registered in registry.yaml`);
    }
  }

  // 5. zodExport symbol present
  for (const [path, c] of schemaFileByExpected) {
    if (!c.zodExport) {
      fail(`${REGISTRY}:${c.line}: ${c.name} missing 'zodExport'`);
      continue;
    }
    if (!existsSync(path)) continue; // already reported as a drift by 3a
    const exports = extractExports(path);
    if (!exports.has(c.zodExport)) {
      fail(`${rel(path)}: zodExport '${c.zodExport}' not exported`);
    }
  }

  // i18n key coverage
  for (const c of registry.components) {
    if (!Array.isArray(c.i18nKeys)) continue;
    for (const key of c.i18nKeys) {
      if (!enKeys.has(key)) fail(`${rel(EN_LOCALE)}: missing i18nKey '${key}' (used by ${c.name})`);
      if (!frKeys.has(key)) fail(`${rel(FR_LOCALE)}: missing i18nKey '${key}' (used by ${c.name})`);
    }
  }

  return errors;
}

let errors;
try {
  errors = main(process.argv.slice(2));
} catch (err) {
  if (err instanceof CouldNotJudge) couldNotJudgeExit(err.file, err.reason);
  couldNotJudgeExit("mosaic-registry-drift-check.mjs", `unexpected error (${err?.message ?? err})`);
}

if (errors.length > 0) {
  for (const e of errors) console.error(e);
  console.error(`\nregistry-drift: ${errors.length} mismatch(es).`);
  process.exit(1);
}
console.log("registry-drift: OK (no mismatch).");
process.exit(0);
