// Gate 2 — the PACKED declarations type-check for a consumer that holds only the peers of the
// peer-free contract (package.json `vantageos.peerFree`), with `skipLibCheck: false`: a declaration
// naming an absent optional peer fails here. With `skipLibCheck: true` it would silently become `any`.
// Under `nodenext`, errors located in another package's declarations are counted and printed, not
// failed: @modelcontextprotocol/ext-apps publishes extension-less relative imports, which that mode
// refuses whoever imports it. Under `bundler`, any error fails.
// Usage: node types-probe.mjs [usage.tsx ...], from a consumer with typescript installed.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const NAME = "@vantageos/mosaic";
const { vantageos } = JSON.parse(readFileSync(`node_modules/${NAME}/package.json`, "utf8"));
const contract = Object.entries(vantageos?.peerFree ?? {});
const keys = contract
  .filter(([, peers]) => peers.every((peer) => existsSync(`node_modules/${peer}/package.json`)))
  .map(([key]) => key);
if (keys.length === 0) {
  console.error("FAIL: types probe — no peer-free contract key matches this consumer's peers");
  process.exit(1);
}
writeFileSync(
  "types-probe-entry.ts",
  `${keys.map((key, i) => `export * as entry${i} from "${NAME}${key.slice(1)}";`).join("\n")}\n`,
);

const jsx = existsSync("node_modules/react/package.json")
  ? { jsx: "react-jsx" }
  : { jsx: "react-jsx", jsxImportSource: "preact" };
let failed = false;
for (const [module, moduleResolution] of [
  ["esnext", "bundler"],
  ["nodenext", "nodenext"],
]) {
  const options = {
    module,
    moduleResolution,
    target: "es2022",
    lib: ["es2023", "dom", "dom.iterable"],
  };
  writeFileSync(
    "tsconfig.json",
    JSON.stringify({
      compilerOptions: {
        ...options,
        ...jsx,
        strict: true,
        noEmit: true,
        skipLibCheck: false,
        types: [],
      },
      files: ["types-probe-entry.ts", ...process.argv.slice(2)],
    }),
  );
  const run = spawnSync("node", ["node_modules/typescript/bin/tsc", "-p", "."], {
    encoding: "utf8",
  });
  const errors = `${run.stdout}`.split("\n").filter((line) => /\berror TS\d+/.test(line));
  const foreign = errors.filter((line) => /^node_modules\/(?!@vantageos\/)/.test(line));
  const onlyForeign = errors.length > 0 && foreign.length === errors.length;
  if (run.status === 0 || (moduleResolution === "nodenext" && onlyForeign)) {
    console.log(
      `PASS: types probe — ${keys.join(", ")} under moduleResolution ${moduleResolution}`,
    );
    if (foreign.length > 0) {
      const files = [...new Set(foreign.map((line) => line.split("(")[0]))];
      console.log(`  ${foreign.length} error(s) in other packages: ${files.join(", ")}`);
    }
    continue;
  }
  failed = true;
  console.error(
    `FAIL: types probe — ${keys.join(", ")} under moduleResolution ${moduleResolution}`,
  );
  console.error(run.error ?? `${run.stdout}${run.stderr}`);
}
process.exit(failed ? 1 : 0);
