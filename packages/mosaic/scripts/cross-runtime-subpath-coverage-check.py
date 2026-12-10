#!/usr/bin/env python3
# =============================================================================
# VENDORED from skill mosaic-cross-runtime-subpath-coverage-check (B-PR1, PR #20).
# Canonical source = VantageRegistry get_skill_content
#   (name=mosaic-cross-runtime-subpath-coverage-check).
# Keep in sync — do not edit logic here without updating the skill.
#
# DEVIATION FROM CANONICAL (documented, must be reconciled upstream):
#   The canonical check.py assumes a CATEGORY-PREFIXED subpath layout
#   (e.g. "./forms/react", "./forms/preact"). vantageos-mosaic ships a
#   RUNTIME-PREFIXED layout instead (e.g. "./react/forms", "./preact/forms",
#   with dist at dist/react/forms.js / dist/preact/forms.js — see
#   scripts/verify-build-parity.sh Gate 1 and package.json exports).
#   Running the canonical script verbatim on this repo yields a FALSE-POSITIVE
#   FAIL (all categories "not-in-exports-map") because it inspects keys that
#   do not exist here, and — critically — it would NOT have caught the real
#   v0.3.0 GA blocker, which was about MISSING ./react/<cat> + ./preact/<cat>
#   entries (runtime-prefixed).
#   The FIRST adaptation below is the subpath construction order
#   (RUNTIME_PREFIXED toggle). The rest — discovery, EXCLUDED_KEYS,
#   --min-bytes, --ga-mode, --json — is unchanged apart from the SECOND DEVIATION below.
#   Tracking: flag back to skill owner so the skill gains a --layout flag
#   (runtime-prefixed | category-prefixed) and this vendored copy can return
#   to verbatim.
#
# SECOND DEVIATION (fail-closed; the canonical skill v1.0.0 has the same defects, reported
# upstream, registry NOT edited from here):
#   - exit codes: 0 pass, 1 coverage gap, 2 an input could not be read (package root,
#     package.json, registry, built entries, an unbuilt tree with no declared built file present,
#     empty category set). The canonical skill leaves the
#     abort exit code unspecified and downgrades a missing registry to a WARNING.
#   - default --package-root is the package this script lives in, not "packages/mosaic" relative
#     to the working directory (the canonical default is cwd-relative).
#   - the registry cross-check never skips: PyYAML absent -> built-in reader; registry absent ->
#     exit 2 unless --skip-registry-check is passed explicitly.
#   - the bare runtime barrels ./react and ./preact are no longer excluded: each one the exports
#     map declares goes through check_file (Step 4b), so an empty barrel is exit 1 by name.
# =============================================================================
"""
mosaic-cross-runtime-subpath-coverage-check — check.py
Reference implementation for skill mosaic-cross-runtime-subpath-coverage-check v1.0.0

Usage:
  python3 check.py [--package-root <path>] [--registry <path>]
                   [--ga-mode] [--json] [--min-bytes <N>]

Exit code: 0 pass; 1 a genuine coverage gap; 2 an input could not be read (fail-closed:
unreadable package root / package.json / registry / built entry, an unbuilt tree where none of
the declared built files exists, a registry that yields no categories, or the two registry readers
disagreeing). One built file missing among present ones is a coverage gap (exit 1).

Skill canonical source: VantageRegistry (get_skill_content name=mosaic-cross-runtime-subpath-coverage-check)
Mission: k57b6d1b  Parent task: k17by79cyj0010p5tphwbyhr9d88jf6n
Hook consumer (B-PR2): k173xamrbhy85at4wdseh80t4988k8f5
CI consumer (B-PR3): this repo, .github/workflows/ci.yml "Gate 4 — Cross-runtime subpath coverage"
"""

import argparse
import json
import os
import re
import sys
from pathlib import Path
from typing import NoReturn, Optional

try:
    import yaml
    HAS_YAML = True
except ImportError:
    HAS_YAML = False


# Exit codes: 0 = pass, 1 = a genuine coverage failure, 2 = an input the check could not read.
# The two are distinct on purpose: an unreadable input must never look like a pass, and must not be
# confused with a real gap. Every unreadable-input path goes through die().
#
# The built tree (dist) follows the same split, decided over the built files the checked entries
# declare (import / module / require / types of every runtime subpath and runtime barrel):
#   - NONE of them exists (no dist directory, or a dist that holds none of them): the build never
#     ran, so there is nothing to judge coverage on. That is an unreadable input: exit 2 via die(),
#     naming the dist path. It is never reported as N `file-not-found` gaps.
#   - SOME exist and one or more are missing: the build ran and did not produce an entry the
#     exports map declares. That is exactly the coverage gap this gate exists to catch: exit 1,
#     the entry named `file-not-found` / `types-file-not-found` / `cjs-file-not-found`.
EXIT_FAIL = 1
EXIT_UNREADABLE = 2


def die(what: str) -> "NoReturn":
    print(f"ERROR: {what}. Aborting (exit {EXIT_UNREADABLE}).", file=sys.stderr)
    sys.exit(EXIT_UNREADABLE)


# Default package root: the package this script lives in (scripts/ is one level below it),
# never the working directory.
DEFAULT_PACKAGE_ROOT = Path(__file__).resolve().parent.parent

# Categories that are NOT component categories even if they look like bare subpaths.
# ./view-config and ./streaming are runtime-free entries (no React, no Preact): they have no
# per-runtime counterpart by design, like ./tokens and ./server.
EXCLUDED_KEYS = {
    ".",
    "./tokens",
    "./server",
    "./view-config",
    "./streaming",
    "./registry.yaml",
}

# The bare runtime barrels. They are not component categories (discover_categories skips them),
# but a consumer imports them like any entry, so each one the exports map declares goes through
# the same check_file as a category subpath: an empty barrel (`export {};`) is a coverage gap
# reported by name. A runtime the exports map does not declare is not graded here.
RUNTIMES = ("react", "preact")
RUNTIME_BARREL_KEYS = {f"./{rt}" for rt in RUNTIMES}

# DEVIATION (see header): vantageos-mosaic exports are runtime-prefixed
# (./react/<cat>, ./preact/<cat>). The canonical skill assumes category-prefixed
# (./<cat>/react). When True, subpaths are built as "./<runtime>/<cat>".
RUNTIME_PREFIXED = True


def _subpath(cat: str, runtime: str) -> str:
    if RUNTIME_PREFIXED:
        return f"./{runtime}/{cat}"
    return f"./{cat}/{runtime}"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Verify Mosaic cross-runtime subpath coverage (bare → /react + /preact)",
        epilog="exit codes: 0 pass, 1 coverage gap, 2 an input could not be read",
    )
    parser.add_argument(
        "--package-root",
        default=str(DEFAULT_PACKAGE_ROOT),
        help="Path to the Mosaic package root containing package.json and dist/ "
        "(default: the package this script lives in, whatever the working directory)",
    )
    parser.add_argument(
        "--registry",
        default=None,
        help="Path to registry YAML (default: <package-root>/registry/index.yaml)",
    )
    parser.add_argument(
        "--skip-registry-check",
        action="store_true",
        help="Do not cross-check the registry (explicit opt-out; a missing registry is otherwise exit 2)",
    )
    parser.add_argument(
        "--ga-mode",
        action="store_true",
        help="Suppress wildcard exports (* keys) and treat only explicit subpaths",
    )
    parser.add_argument(
        "--json",
        dest="json_output",
        action="store_true",
        help="Emit raw JSON to stdout instead of human-readable summary",
    )
    parser.add_argument(
        "--min-bytes",
        type=int,
        default=50,
        help="Minimum file size in bytes to consider a dist file non-empty (default: 50)",
    )
    return parser.parse_args()


def resolve_package_root(raw_path: str) -> Path:
    p = Path(raw_path).resolve()
    if not p.exists():
        die(f"Package root not found at {p}")
    pkg_json = p / "package.json"
    if not pkg_json.is_file():
        die(f"package.json not found at {pkg_json}")
    return p


def load_exports(package_root: Path) -> dict:
    pkg_json = package_root / "package.json"
    try:
        with pkg_json.open() as f:
            data = json.load(f)
    except (OSError, ValueError) as err:
        die(f"could not read {pkg_json}: {err}")
    exports = data.get("exports") if isinstance(data, dict) else None
    if not isinstance(exports, dict):
        die(f"{pkg_json} has no readable \"exports\" map")
    return exports


def discover_categories(exports: dict, ga_mode: bool) -> list[str]:
    """Return bare-import category names (e.g. 'forms' from './forms')."""
    categories = []
    for key in exports:
        if key in EXCLUDED_KEYS or key in RUNTIME_BARREL_KEYS:
            continue
        if not key.startswith("./"):
            continue
        suffix = key[2:]  # strip "./"
        if "/" in suffix:
            continue  # not a bare key
        if ga_mode and "*" in suffix:
            continue  # wildcard — skip in ga-mode
        categories.append(suffix)
    return sorted(categories)


class RegistryReadError(Exception):
    """The registry text cannot be read as a registry by the built-in reader."""


_CATEGORY_LINE = re.compile(r"^\s*(?:-\s+)?category\s*:")
# value forms found in the real registry.yaml: a bare word; also quoted forms and a trailing
# `# comment`, all valid YAML. Block/flow/alias/tag indicators are NOT read: they are refused.
_CATEGORY_VALUE = re.compile(
    r"""^\s*(?:-\s+)?category\s*:\s*(?:"([^"]*)"|'([^']*)'|([^\s#"'>|&*\[{!][^\s#]*))\s*(?:#.*)?$"""
)


def read_registry_builtin(text: str) -> list:
    """
    Dependency-free reader for the registry shape: a top-level `components:` key whose items carry
    `category: <value>` lines. Every `category:` line must parse (comments and quotes accepted);
    a line it cannot read, a missing `components:` key, or zero categories raises
    RegistryReadError. It never returns a partial or empty answer.
    """
    lines = text.splitlines()
    if not any(re.match(r"^components\s*:\s*(?:#.*)?$", ln) for ln in lines):
        raise RegistryReadError('no top-level "components:" list (unknown registry shape)')
    parsed = []
    for ln in lines:
        if not _CATEGORY_LINE.match(ln):
            continue
        m = _CATEGORY_VALUE.match(ln)
        if not m:
            raise RegistryReadError(f"cannot read category line {ln.strip()!r}")
        parsed.append(next(g for g in m.groups() if g is not None))
    if not parsed:
        raise RegistryReadError("the registry declares no categories")
    return parsed


def load_registry(registry_path: Path) -> set:
    """
    Category names declared in the registry. Never an empty answer: a registry that yields no
    categories, has no `components` list, or is read differently by the two readers is exit 2.
    With PyYAML present BOTH readers run and must agree, so the dependency-free fallback used in
    CI can never silently diverge from the real parser.
    """
    if not registry_path.is_file():
        die(f"registry not found at {registry_path} (pass --skip-registry-check to opt out)")
    try:
        text = registry_path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as err:
        die(f"could not read registry {registry_path}: {err}")

    try:
        builtin = read_registry_builtin(text)
        builtin_error = None
    except RegistryReadError as err:
        builtin, builtin_error = None, err

    if not HAS_YAML:
        if builtin is None:
            die(f"could not read registry {registry_path}: {builtin_error}")
        return set(builtin)

    try:
        data = yaml.safe_load(text)
    except yaml.YAMLError as err:
        die(f"registry {registry_path} is not valid YAML: {err}")
    components = data.get("components") if isinstance(data, dict) else None
    if not isinstance(components, list) or not components:
        die(f'registry {registry_path} has no non-empty "components" list')
    categories = [c.get("category") for c in components if isinstance(c, dict)]
    if not categories or not all(isinstance(c, str) and c for c in categories):
        die(f"registry {registry_path}: every component needs a string category")
    if builtin is None:
        die(
            f"the two registry readers disagree on {registry_path}: PyYAML read it, "
            f"the built-in reader could not ({builtin_error})"
        )
    if set(builtin) != set(categories):
        die(
            f"the two registry readers disagree on {registry_path}: PyYAML read "
            f"{sorted(set(categories))}, the built-in reader read {sorted(set(builtin))}"
        )
    return set(categories)


# Words after which a `/` starts a regular expression literal rather than a division.
_REGEX_AFTER_WORDS = {
    "return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case",
    "do", "else", "yield", "await",
}
# Characters after which a `/` starts a regular expression literal rather than a division.
_REGEX_AFTER_PUNCT = set("(,=:[!&|?{};+-*%<>~^")


def mask_comments_and_strings(text: str) -> str:
    """
    Blank every comment, string literal, template literal and regular expression literal of a
    JS/TS text, keeping its length and its newlines, so a regex over the result only sees code.

    One left-to-right scanner handles comments and strings together: a `//` or `/*` inside a
    string is not a comment, and a quote inside a comment or a regex literal is not a string.
    Forms: `// …` and `/* … */` comments; '…' and "…" strings (backslash escapes); `…` templates,
    WHOLE: the `${…}` expressions are blanked with the template (a built entry never declares an
    export inside a template expression), scanned only to find the template's real end, nested
    strings and templates included; /…/flags regex literals (backslash escapes and `[…]` classes),
    recognised after an operator, an opening bracket or a keyword such as `return`.
    An unterminated literal or comment blanks to the end of the text: the check then counts fewer
    exports, never more (fail closed).
    """
    out = list(text)
    n = len(text)
    i = 0
    # stack of open template frames: ["tpl"] = in template text, an int = brace depth inside ${…}
    stack: list = []
    prev = ""  # last significant token: a punctuation char, a word, or "v" for a value

    def blank(a: int, b: int) -> None:
        for k in range(a, min(b, n)):
            if out[k] != "\n":
                out[k] = " "

    while i < n:
        c = text[i]
        if stack and stack[-1] == "tpl":
            if c == "\\":
                blank(i, i + 2)
                i += 2
            elif c == "`":
                blank(i, i + 1)
                stack.pop()
                i += 1
                if not stack:
                    prev = "v"
            elif c == "$" and text.startswith("${", i):
                blank(i, i + 2)
                stack.append(0)
                i += 2
            else:
                blank(i, i + 1)
                i += 1
            continue
        start = i
        if text.startswith("//", i):
            j = text.find("\n", i)
            i = n if j < 0 else j
            blank(start, i)
            continue
        if text.startswith("/*", i):
            j = text.find("*/", i + 2)
            i = n if j < 0 else j + 2
            blank(start, i)
            continue
        if c in "'\"":
            i += 1
            while i < n and text[i] != c and text[i] != "\n":
                i += 2 if text[i] == "\\" else 1
            i = min(i, n)
            blank(start + 1, i)  # the content; the quotes stay
            if i < n and text[i] == c:
                i += 1
            if stack:
                blank(start, i)
            prev = "v"
            continue
        if c == "`":
            blank(i, i + 1)
            stack.append("tpl")
            i += 1
            continue
        if c == "/" and (prev == "" or prev in _REGEX_AFTER_PUNCT or prev in _REGEX_AFTER_WORDS):
            i += 1
            in_class = False
            while i < n and text[i] != "\n":
                ch = text[i]
                if ch == "\\":
                    i += 2
                    continue
                if ch == "[":
                    in_class = True
                elif ch == "]":
                    in_class = False
                elif ch == "/" and not in_class:
                    break
                i += 1
            i = min(i + 1, n)
            while i < n and (text[i].isalnum() or text[i] in "_$"):
                i += 1
            blank(start, i)
            prev = "v"
            continue
        if c.isalnum() or c in "_$":
            while i < n and (text[i].isalnum() or text[i] in "_$"):
                i += 1
            word = text[start:i]
            prev = word if word in _REGEX_AFTER_WORDS else "v"
        else:
            if stack and isinstance(stack[-1], int):  # inside a ${…} expression
                if c == "{":
                    stack[-1] += 1
                elif c == "}":
                    if stack[-1] == 0:
                        stack.pop()  # back to the enclosing template's text
                    else:
                        stack[-1] -= 1
            if not c.isspace():
                prev = "v" if c in ")]}" else c
            i += 1
        if stack:
            blank(start, i)
    return "".join(out)


_IDENT = r"[A-Za-z_$][\w$]*"
_CJS_ASSIGN = re.compile(rf"(?<![\w$.])exports\.({_IDENT})\s*=(?![=>])")
_CJS_DEFINE = re.compile(r"""\bObject\.defineProperty\(\s*exports\s*,\s*['"]""")
_CJS_DEFINE_NAME = re.compile(rf"""\bObject\.defineProperty\(\s*exports\s*,\s*(['"])({_IDENT})\1""")


def count_exported_symbols(text: str, module_format: str = "esm") -> int:
    """
    Count the symbols a built entry exports. Zero means the entry is a shell: byte size cannot
    tell (a sourcemap comment alone exceeds --min-bytes). Comments, string literals, template
    literals (whole, `${…}` included) and regex literals are blanked first
    (mask_comments_and_strings), so export text inside a string or a comment counts 0.

    module_format="esm" (the `import` entry and the `types` .d.ts entry). Forms recognised (the
    ES module export grammar, closed set; whitespace optional where the grammar allows, so
    minified output such as `export{a as b}` counts):
      export { a, b as c }            (also `export { a } from "x"`, `export type { T }`)
      export * from "x"  /  export * as ns from "x"
      export [declare] const|let|var|function|class|interface|type|enum|namespace|abstract|async NAME
      export default ...
    `export {}` (no names) counts 0.

    module_format="cjs" (the `require` entry). Forms recognised = the forms tsup emits in this
    package's built dist/**/*.cjs (tsup with `treeshake: true`, rollup-style CommonJS output),
    derived from a census of all 28 built .cjs files:
      exports.NAME = …                              (27 of 28 files)
      Object.defineProperty(exports, "NAME", {…})   (re-export getter; dist/server/config-view.cjs)
    `Object.defineProperty(exports, '__esModule', …)` is a marker, not a symbol: it counts 0.
    NOT recognised, because tsup does not emit them here: esbuild's native CommonJS form
    (`__export(target, { NAME: … })` + `module.exports = __toCommonJS(target)`, emitted when
    treeshake is off), `module.exports = {…}`, and `exports["NAME"] = …`. Such an entry counts 0
    and is reported by name, so a build-config change that switches the output form fails loudly
    instead of passing unread.

    Anything else counts 0 and the entry is reported by name: the check fails closed, it never
    skips an entry it cannot read.
    """
    text_masked = mask_comments_and_strings(text)
    if module_format == "cjs":
        names = set(_CJS_ASSIGN.findall(text_masked))
        for m in _CJS_DEFINE.finditer(text_masked):
            # the name sits inside a (masked) string: read it at the same offset in the original
            original = _CJS_DEFINE_NAME.match(text, m.start())
            if original:
                names.add(original.group(2))
        names.discard("__esModule")
        return len(names)
    if module_format != "esm":
        raise ValueError(f"unknown module format {module_format!r}")
    text = text_masked
    n = 0
    for m in re.finditer(r"\bexport\s*(?:type\s*)?\{([^}]*)\}", text):
        n += len([x for x in m.group(1).split(",") if x.strip()])
    n += len(re.findall(r"\bexport\s*\*", text))
    n += len(re.findall(
        r"\bexport\s+(?:declare\s+)?(?:default\b|const\b|let\b|var\b|function\b|class\b|"
        r"interface\b|type\b\s+\w|enum\b|namespace\b|abstract\b|async\b)",
        text,
    ))
    return n


def _read_entry(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as err:
        die(f"could not read built entry {path}: {err}")


def check_file(exports: dict, exports_key: str, package_root: Path, min_bytes: int):
    """
    Check one exports key (e.g. './react/forms').
    Returns a reason string if it fails, or None if it passes.
    """
    if exports_key not in exports:
        return "not-in-exports-map"
    entry = exports[exports_key]
    # Prefer 'import' field; fall back to 'module' then 'require'
    dist_field = next((f for f in ("import", "module", "require") if entry.get(f)), None)
    if dist_field is None:
        return "no-import-field"
    dist_rel = entry[dist_field]
    dist_format = "cjs" if dist_field == "require" else "esm"
    dist_abs = (package_root / dist_rel).resolve()
    if not dist_abs.exists():
        return "file-not-found"
    size = dist_abs.stat().st_size
    if size < min_bytes:
        return f"file-empty"
    # Content, not presence: consumers import symbols. Check EVERY surface they
    # resolve through the exports map: the runtime entry ("import"), the type
    # entry ("types") and, when declared, the CommonJS entry ("require").
    # A populated entry must export >= 1 symbol on each.
    types_rel = entry.get("types")
    if not types_rel:
        return "no-types-field"
    types_abs = (package_root / types_rel).resolve()
    if not types_abs.exists():
        return f"types-file-not-found ({types_rel})"
    for rel, path, fmt in ((dist_rel, dist_abs, dist_format), (types_rel, types_abs, "esm")):
        if count_exported_symbols(_read_entry(path), fmt) == 0:
            return f"exports-zero-symbols ({rel})"
    cjs_rel = entry.get("require")
    if cjs_rel and dist_field != "require":
        cjs_abs = (package_root / cjs_rel).resolve()
        if not cjs_abs.is_file():
            return f"cjs-file-not-found ({cjs_rel})"
        if count_exported_symbols(_read_entry(cjs_abs), "cjs") == 0:
            return f"cjs-exports-zero-symbols ({cjs_rel})"
    return None


BUILT_FIELDS = ("import", "module", "require", "types")


def require_built_tree(exports: dict, checked_keys: list, package_root: Path) -> None:
    """
    An unbuilt tree is an unreadable input, not a coverage gap (see the exit-code contract above).
    Collect every built file the checked entries declare; if NONE exists, die naming the dist path
    (the deepest directory holding all of them, e.g. <package-root>/dist). If at least one exists,
    the build ran, and each missing file is left to check_file as a per-entry gap (exit 1).
    """
    declared = []
    for key in checked_keys:
        entry = exports.get(key)
        if not isinstance(entry, dict):
            continue
        for field in BUILT_FIELDS:
            rel = entry.get(field)
            if isinstance(rel, str) and rel:
                declared.append((package_root / rel).resolve())
    if not declared or any(p.exists() for p in declared):
        return
    dist_dir = Path(os.path.commonpath([str(p.parent) for p in declared]))
    state = "does not exist" if not dist_dir.exists() else f"holds none of the {len(declared)} declared built files"
    die(f"built tree not found: dist directory {dist_dir} {state} (run the build before Gate 4)")


def run_check(
    package_root: Path,
    registry_path: Optional[Path],
    ga_mode: bool,
    min_bytes: int,
) -> dict:
    exports = load_exports(package_root)
    categories = discover_categories(exports, ga_mode)
    if not categories:
        die(f"no bare category exports found in {package_root / 'package.json'} (nothing to check would pass vacuously)")
    registry_categories = load_registry(registry_path) if registry_path is not None else None

    checked_keys = [_subpath(cat, rt) for cat in categories for rt in RUNTIMES]
    checked_keys += sorted(k for k in RUNTIME_BARREL_KEYS if k in exports)
    require_built_tree(exports, checked_keys, package_root)

    missing = []

    # Step 4 — verify each bare-export category
    for cat in categories:
        for runtime in RUNTIMES:
            subpath = _subpath(cat, runtime)
            reason = check_file(exports, subpath, package_root, min_bytes)
            if reason:
                missing.append({
                    "component": cat,
                    "subpath": subpath,
                    "reason": reason,
                })

    # Step 4b — the bare runtime barrels (./react, ./preact): same check_file, same symbol count
    for barrel in sorted(RUNTIME_BARREL_KEYS):
        if barrel not in exports:
            continue
        reason = check_file(exports, barrel, package_root, min_bytes)
        if reason:
            missing.append({
                "component": barrel[2:],
                "subpath": barrel,
                "reason": reason,
            })

    # Step 5 — registry cross-check
    if registry_categories is not None:
        for rcat in sorted(registry_categories):
            checks = (
                (f"./{rcat}", "registry-declared-no-bare-export"),
                (_subpath(rcat, "react"), "registry-declared-no-react-export"),
                (_subpath(rcat, "preact"), "registry-declared-no-preact-export"),
            )
            for subpath, reason in checks:
                # Check if this is already in missing (dedup)
                already = any(
                    m["component"] == rcat and m["subpath"] == subpath
                    for m in missing
                )
                if already:
                    continue
                if subpath not in exports:
                    missing.append({
                        "component": rcat,
                        "subpath": subpath,
                        "reason": reason,
                    })

    return {
        "pass": len(missing) == 0,
        "missing": missing,
    }


def emit_human(result: dict, package_root: Path, registry_path: Optional[Path], categories_count: int) -> None:
    print("Mosaic cross-runtime subpath coverage check")
    print(f"Package root : {package_root}")
    print(f"Registry     : {registry_path if registry_path is not None else '(skipped by --skip-registry-check)'}")
    print(f"Categories   : {categories_count} bare exports found")
    print()
    if result["pass"]:
        print(f"PASS (0 missing entries)")
        print()
        print(f"All {categories_count} categories have /react and /preact counterparts exporting at least one symbol,")
        print("and every bare runtime barrel the exports map declares (./react, ./preact) exports at least one symbol.")
    else:
        n = len(result["missing"])
        print(f"FAIL ({n} missing {'entry' if n == 1 else 'entries'})")
        print()
        print("Missing entries:")
        for m in result["missing"]:
            comp = m["component"]
            sub = m["subpath"]
            reason = m["reason"]
            print(f"  [{comp:<14}] {sub:<30} — {reason}")


def main() -> None:
    args = parse_args()
    package_root = resolve_package_root(args.package_root)

    registry_path: Optional[Path]
    if args.skip_registry_check:
        registry_path = None
    elif args.registry:
        registry_path = Path(args.registry).resolve()
    else:
        registry_path = package_root / "registry" / "index.yaml"
        if not registry_path.exists():
            registry_path = package_root / "registry.yaml"

    exports = load_exports(package_root)
    categories = discover_categories(exports, args.ga_mode)

    result = run_check(package_root, registry_path, args.ga_mode, args.min_bytes)

    if args.json_output:
        print(json.dumps(result, indent=2))
    else:
        emit_human(result, package_root, registry_path, len(categories))

    sys.exit(0 if result["pass"] else EXIT_FAIL)


if __name__ == "__main__":
    main()
