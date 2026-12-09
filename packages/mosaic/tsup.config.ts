import { readFile, writeFile } from "node:fs/promises";
import { type Options, defineConfig } from "tsup";

// esbuild's `Plugin` type, derived from tsup's own `Options` so we don't need
// `esbuild` as a direct devDependency (it is only a transitive dep of tsup and
// is therefore not type-resolvable from this config under `tsc --noEmit`).
type EsbuildPlugin = NonNullable<Options["esbuildPlugins"]>[number];

/**
 * esbuild plugin — rewrite EVERY `react*` specifier to its preact equivalent
 * for the preact runtime pass, and mark the result external.
 *
 * Why a plugin and not `esbuildOptions.alias`:
 * tsup auto-externalises all `dependencies` + `peerDependencies` BEFORE the
 * alias map is consulted. `react`, `react-dom` and (critically) the automatic
 * JSX runtime import `react/jsx-runtime` are peerDeps, so esbuild externalised
 * them verbatim and the alias never fired. The preact bundles that re-export a
 * shared React implementation (progress/input/confirmation/forms) therefore
 * shipped `import … from "react/jsx-runtime"` + `import … from "react"`.
 *
 * Consequence (Gate 2 peerDeps-optionality bug): a react-only consumer HAS
 * react installed, so `@vantageos/mosaic/preact/*` resolved successfully even
 * though preact was absent — optionality broken. An `onResolve` hook runs
 * regardless of auto-externalisation, so it deterministically maps:
 *   react                 → preact/compat
 *   react-dom             → preact/compat
 *   react-dom/client      → preact/compat/client
 *   react/jsx-runtime     → preact/jsx-runtime
 *   react/jsx-dev-runtime → preact/jsx-runtime   (preact has no dev runtime)
 * and keeps them external so the preact bundles import ONLY preact specifiers.
 * Result: a react-only consumer (no preact) can no longer resolve any
 * /preact/* subpath, and symmetrically the react pass never references preact.
 */
const reactToPreact: EsbuildPlugin = {
  name: "mosaic-react-to-preact",
  setup(build) {
    const map: Record<string, string> = {
      react: "preact/compat",
      "react-dom": "preact/compat",
      "react-dom/client": "preact/compat/client",
      "react/jsx-runtime": "preact/jsx-runtime",
      "react/jsx-dev-runtime": "preact/jsx-runtime",
    };
    // Match the react family exactly (including the jsx runtimes) so nothing
    // slips through. Anchored regex avoids rewriting e.g. `react-i18next`.
    build.onResolve(
      { filter: /^react(-dom)?(\/(client|jsx-runtime|jsx-dev-runtime))?$/ },
      (args) => {
        const replacement = map[args.path];
        if (!replacement) return undefined;
        return { path: replacement, external: true };
      },
    );
  },
};

/**
 * Multi-runtime tsup configuration (v0.2.0 — T3-A).
 *
 * Strategy: three sibling configs returned as an array (tsup runs them
 * sequentially, each with its own output rules).
 *
 *   1. **Legacy / React pass** — preserves v0.1.2 root entries (back-compat)
 *      AND adds the new `runtimes/react/<cat>` subpath entries. ESM + CJS.
 *      `react`, `react-dom` and friends are externalised (consumer-provided).
 *
 *   2. **Preact pass** — `runtimes/preact/<cat>` entries only, ESM-only.
 *      `esbuildOptions.alias` rewrites `react` → `preact/compat` and
 *      `react-dom` → `preact/compat` at build time. This lets shared
 *      .schema.ts / .logic.ts files (no JSX) ship verbatim, while any
 *      JSX in the preact runtime tree resolves hook imports through compat.
 *      Per spec §1.4 + §18.1.
 *
 *   3. **Tokens re-export pass** — convenience `dist/tokens.js` shim that
 *      re-exports from `@vantageos/mosaic-tokens` so consumers can
 *      `import { tokens } from "@vantageos/mosaic/tokens"`. Skeleton only
 *      until T3-B implements the upstream tokens package.
 *
 * The bare runtime barrels (`react/index`, `preact/index`) re-export the category barrels and the
 * host hooks that load no optional peer; Gate 4 and Gate 2's exports probe fail on an empty one.
 * Drift gate walks `src/components/**` only — runtime tree is invisible to it.
 */

/**
 * ECharts (optional peer) stays external in every pass: `echarts/core`, `echarts/charts`,
 * `echarts/components`, `echarts/renderers`. Only the chart entries import it, so the root and
 * category entries never load it (dist/index.js size is unchanged by Chart).
 */
const ECHARTS_EXTERNAL = /^echarts($|\/)/;

/**
 * Mermaid (optional peer) stays external in every pass, like ECharts: only the diagram entries
 * import it, so the root and category entries never load it (dist/index.js size is unchanged).
 */
const MERMAID_EXTERNAL = /^mermaid($|\/)/;

const REACT_EXTERNAL = [
  "react",
  "react-dom",
  "react-dom/client",
  "react-i18next",
  "react-hook-form",
  "@hookform/resolvers",
  "@hookform/resolvers/zod",
  "@mcp-ui/client",
  "rxjs",
  ECHARTS_EXTERNAL,
  MERMAID_EXTERNAL,
];

const PREACT_EXTERNAL = [
  "preact",
  "preact/hooks",
  "preact/jsx-runtime",
  "preact/compat",
  "preact/compat/client",
  "react-i18next",
  "react-hook-form",
  "@hookform/resolvers",
  "@hookform/resolvers/zod",
  "@mcp-ui/client",
  "rxjs",
  ECHARTS_EXTERNAL,
  MERMAID_EXTERNAL,
];

const VIRTUAL_BUNDLED = [/^@tanstack\/(react-virtual|virtual-core)($|\/)/];

/**
 * React-pass entries that render React components. Each ships `"use client";` as its FIRST line,
 * so a React Server Component (Next.js App Router) that imports one receives client references
 * instead of evaluating hooks in the server layer, where `useState` and friends do not exist.
 *
 * Why a post-build step and not `banner`: esbuild drops module-level directives from bundled
 * sources, and tsup's `treeshake: true` re-bundles every chunk through rollup, which removes a
 * `banner` directive too ("Module level directives cause errors when bundled"). `onSuccess` runs
 * after every format of this pass is written, so the directive is the last edit to the file.
 */
const REACT_CLIENT_ENTRIES = {
  // v0.1.2 back-compat root entries — preserved verbatim
  index: "src/index.ts",
  progress: "src/components/progress/index.ts",
  input: "src/components/input/index.ts",
  display: "src/components/display/index.ts",
  artifacts: "src/components/artifacts/index.ts",
  confirmation: "src/components/confirmation/index.ts",
  media: "src/components/media/index.ts",
  forms: "src/components/forms/index.ts",
  // v0.2.0 react runtime subpaths
  "react/index": "src/runtimes/react/index.ts",
  "react/progress": "src/runtimes/react/components/progress/index.ts",
  "react/input": "src/runtimes/react/components/input/index.ts",
  "react/display": "src/runtimes/react/components/display/index.ts",
  "react/artifacts": "src/runtimes/react/components/artifacts/index.ts",
  "react/confirmation": "src/runtimes/react/components/confirmation/index.ts",
  "react/media": "src/runtimes/react/components/media/index.ts",
  "react/forms": "src/runtimes/react/components/forms/index.ts",
  "react/host": "src/runtimes/react/host/index.ts",
  // Chart (Apache ECharts) on its own subpath, outside the root and category entries
  chart: "src/runtimes/react/chart/index.ts",
  "react/chart": "src/runtimes/react/chart/index.ts",
  // Diagram (Mermaid) on its own subpath, outside the root and category entries
  diagram: "src/runtimes/react/diagram/index.ts",
  "react/diagram": "src/runtimes/react/diagram/index.ts",
};

/**
 * React-pass entries with no React at runtime. They must NOT carry the directive: a server module
 * importing one (an MCP server validating its view config) needs the real functions, and a client
 * reference cannot be called on the server.
 */
const REACT_PASS_SERVER_ENTRIES = {
  server: "src/server/create-mosaic-resource.ts",
  "server/resource": "src/server/mcp-app-resource.ts",
  "server/config-view": "src/server/config-view.ts",
  // React-free view-config parser (servers validate a config without a UI runtime)
  "view-config": "src/view-config/index.ts",
  // rxjs-backed postMessage stream, kept out of the root entry (rxjs is an optional peer)
  streaming: "src/streaming/index.ts",
  host: "src/host/host-context.ts",
};

const USE_CLIENT = '"use client";';
const REACT_IMPORT =
  /\bfrom\s*["']react(-dom)?(\/[a-z-]+)?["']|\brequire\(["']react(-dom)?(\/[a-z-]+)?["']\)/;
const REACT_PASS_FORMAT_EXTENSIONS = [".js", ".cjs"];

/**
 * Prepend the directive to every client entry of the React pass (both formats), shifting its
 * source map by one generated line, then refuse the build if a server entry imports React: such
 * an entry belongs in REACT_CLIENT_ENTRIES. A missing output file throws (readFile), never skips.
 */
async function markClientEntries(): Promise<void> {
  for (const name of Object.keys(REACT_CLIENT_ENTRIES)) {
    for (const ext of REACT_PASS_FORMAT_EXTENSIONS) {
      const file = `dist/${name}${ext}`;
      const code = await readFile(file, "utf8");
      if (code.startsWith(USE_CLIENT)) continue;
      await writeFile(file, `${USE_CLIENT}\n${code}`);
      const map = JSON.parse(await readFile(`${file}.map`, "utf8")) as { mappings: string };
      map.mappings = `;${map.mappings}`;
      await writeFile(`${file}.map`, JSON.stringify(map));
    }
  }
  for (const name of Object.keys(REACT_PASS_SERVER_ENTRIES)) {
    for (const ext of REACT_PASS_FORMAT_EXTENSIONS) {
      const file = `dist/${name}${ext}`;
      if (REACT_IMPORT.test(await readFile(file, "utf8"))) {
        throw new Error(`${file} imports react but is not a client entry (REACT_CLIENT_ENTRIES)`);
      }
    }
  }
}

const reactPass: Options = {
  entry: { ...REACT_CLIENT_ENTRIES, ...REACT_PASS_SERVER_ENTRIES },
  format: ["esm", "cjs"],
  dts: true,
  sourcemap: true,
  // v0.2.2 fix: `clean: true` here races with sibling passes (preact + tokens)
  // when tsup runs them in parallel. The react DTS pass finishes last (~35s)
  // and previously wiped `dist/preact/*.d.ts` + `dist/tokens.d.ts` written
  // by the earlier passes. Pre-build cleaning is now handled by the
  // `prebuild` script in package.json (`rimraf dist`). See §18.5 contract.
  clean: false,
  treeshake: true,
  splitting: false,
  external: REACT_EXTERNAL,
  // Bundle the virtualizer (a devDependency, not a runtime dependency): its
  // `@tanstack/react-virtual` package declares react as a peer, so a hard
  // dependency on it made a server-only npm consumer install react + react-dom.
  // react / react-dom imported inside the bundled code stay external via
  // REACT_EXTERNAL above.
  noExternal: VIRTUAL_BUNDLED,
  onSuccess: markClientEntries,
};

const preactPass: Options = {
  entry: {
    "preact/index": "src/runtimes/preact/index.ts",
    "preact/progress": "src/runtimes/preact/components/progress/index.ts",
    "preact/input": "src/runtimes/preact/components/input/index.ts",
    "preact/display": "src/runtimes/preact/components/display/index.ts",
    "preact/artifacts": "src/runtimes/preact/components/artifacts/index.ts",
    "preact/confirmation": "src/runtimes/preact/components/confirmation/index.ts",
    "preact/media": "src/runtimes/preact/components/media/index.ts",
    "preact/forms": "src/runtimes/preact/components/forms/index.ts",
    "preact/host": "src/runtimes/preact/host/index.ts",
    "preact/chart": "src/runtimes/preact/chart/index.ts",
    "preact/diagram": "src/runtimes/preact/diagram/index.ts",
  },
  format: ["esm"],
  dts: true,
  sourcemap: true,
  // Do NOT clean — would wipe the react pass output
  clean: false,
  treeshake: true,
  splitting: false,
  external: PREACT_EXTERNAL,
  // `noExternal` makes tsup's own `external` onResolve plugin RETURN UNDEFINED
  // for the react family (instead of externalising them verbatim), letting the
  // `reactToPreact` plugin below intercept and rewrite them to preact. Without
  // this, tsup externalises `react` / `react/jsx-runtime` first (peerDeps are
  // auto-external) and our rewrite never runs — that was the Gate 2 bug.
  // The bundled virtualizer's own react imports take the same path.
  noExternal: [/^react($|-dom|\/jsx-runtime|\/jsx-dev-runtime|-dom\/client)/, ...VIRTUAL_BUNDLED],
  // onResolve plugin (not esbuildOptions.alias): runs AFTER tsup's external
  // plugin returns undefined for the react family, deterministically mapping
  // every react specifier to its preact equivalent + marking it external.
  esbuildPlugins: [reactToPreact],
};

const tokensReexportPass: Options = {
  entry: {
    tokens: "src/tokens-reexport.ts",
  },
  format: ["esm", "cjs"],
  dts: true,
  sourcemap: true,
  clean: false,
  treeshake: true,
  splitting: false,
  external: ["@vantageos/mosaic-tokens"],
};

export default defineConfig([reactPass, preactPass, tokensReexportPass]);
