/**
 * Post-build: the Preact entries' declarations name Preact, like their code. The bundler's
 * react-to-preact plugin does not see the declarations pass, which keeps `react` and
 * `react/jsx-runtime`: a Preact consumer has neither, so its components became `any`, or failed to
 * compile with `skipLibCheck: false`.
 *
 * Refuses the build when no declaration is found, or when one names a React module this map does
 * not know.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { REACT_TO_PREACT } from "./react-to-preact.ts";

const DIR = "dist/preact";
const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])(react(?:-dom)?(?:\/[a-z-]+)*)\2/g;

const files = readdirSync(DIR).filter((name) => /\.d\.[cm]?ts$/.test(name));
if (files.length === 0) throw new Error(`${DIR}: no declaration file to rewrite`);

let rewritten = 0;
for (const name of files) {
  const file = join(DIR, name);
  const before = readFileSync(file, "utf8");
  const after = before.replace(SPECIFIER, (_match, lead: string, quote: string, from: string) => {
    const to = REACT_TO_PREACT[from];
    if (!to) throw new Error(`${file} names ${from}, which has no Preact equivalent in the map`);
    rewritten += 1;
    return `${lead}${quote}${to}${quote}`;
  });
  if (after !== before) writeFileSync(file, after);
}
console.log(
  `preact declarations: ${rewritten} React specifier(s) rewritten in ${files.length} files`,
);
