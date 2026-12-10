# Cross-Runtime Subpath Coverage Gate (CI Gate 4)

> Bilingual doc — English first, French below. / Doc bilingue — anglais d'abord, français ensuite.

## EN — What this gate enforces

Every **bare component category** declared in `packages/mosaic/package.json`
`exports` (e.g. `./forms`, `./progress`, `./display`, `./artifacts`,
`./confirmation`, `./media`, `./input`) MUST also be exported under **both**
runtimes:

- `./react/<category>` → a non-empty `dist/react/<category>.js`
- `./preact/<category>` → a non-empty `dist/preact/<category>.js`

"Non-empty" means the built dist artifact exists and is at least `--min-bytes`
bytes (default 50), AND that every file the entry's `exports` map names exports
at least one symbol: the `import` `.js`, the `types` `.d.ts` and, when the entry
declares one, the `require` `.cjs` (CommonJS forms recognised: those tsup emits
here, `exports.NAME = …` and `Object.defineProperty(exports, "NAME", …)`).
Comments, string literals, template literals and regex literals are masked
before counting, so `export` text inside a string is not an export. A file that
exports nothing is reported by name (`exports-zero-symbols (<file>)`,
`cjs-exports-zero-symbols (<file>)`, `cjs-file-not-found (<file>)`). The gate
inspects the real `dist/` files named by the `exports` map — not just the
presence of the export key — so an empty stub or a build that silently dropped
a runtime pass is caught.

Categories excluded from the check (they are not component categories):
`.`, `./tokens`, `./server`, `./view-config`, `./streaming`, `./registry.yaml`.

The bare runtime barrels `./react` and `./preact` are not categories either, but
a consumer imports them like any entry: each one the `exports` map declares goes
through the same check (Step 4b), so an empty barrel (`export {};`) fails by
name, e.g. `[react] ./react — exports-zero-symbols (./dist/react/index.js)`.

When PyYAML is available the gate also runs an optional **registry
cross-check** (Step 5): every `category` declared in
`packages/mosaic/registry.yaml` must have its bare + `/react` + `/preact`
export keys present. PyYAML is **not** required — without it the gate reads the
registry with its built-in reader, so Step 5 always runs; a missing or unreadable
registry is exit 2 unless `--skip-registry-check` is passed.

## EN — Why (the v0.3.0 GA blocker)

The original v0.3.0 GA blocker was **6 foundation components present as bare
exports but missing from `/react` + `/preact`** — they shipped as silent empty
stubs. Type-check, lint, unit tests, and even `size-limit` (which only reads a
couple of fixed entry files) all passed. Consumers importing
`@vantageos/mosaic/react/<category>` got nothing.

This gate is the fail-fast that would have caught that: it walks **every** bare
category and asserts a non-empty dist artifact under both runtimes. No silent
empty-stub ship.

## EN — How it runs in CI

Defined in `.github/workflows/ci.yml` as the job
**`cross-runtime-subpath-coverage`** ("Gate 4 — Cross-runtime subpath
coverage"):

- `needs: build-parity-cross-runtime` (Gate 1) — runs after the build-parity
  gate so it does not duplicate earlier failures.
- Builds `@vantageos/mosaic-tokens` then `@vantageos/mosaic` so `dist/` exists
  (the check inspects dist files).
- Runs:
  ```bash
  python3 packages/mosaic/scripts/cross-runtime-subpath-coverage-check.py \
    --package-root packages/mosaic --ga-mode
  ```
- Exit `0` = pass (all categories covered). Exit `1` = fail (CI red) with a
  diagnostic naming each missing `component × runtime` and the reason
  (`not-in-exports-map`, `file-not-found`, `file-empty`, …). Exit `2` = an
  input the gate could not read: among them an unbuilt tree (none of the
  declared built files exists, the dist path is named — run the build first).
  One built file missing among present ones stays a coverage gap (exit `1`).

`--ga-mode` suppresses wildcard (`*`) export keys so only explicit subpaths are
graded. `python3` ships on `ubuntu-latest`; **no `pip install` is added** — the
script's graceful no-PyYAML fallback keeps the Python dependency surface at zero.

The gate is **additive**: it does not weaken or replace any existing gate
(Gate 1 build-parity, Gate 2 peerDeps smoke, Gate 3 coherence, or the `ci`
job). It is the CI-side equivalent of the B-PR2 npm-publish hook
(`enforce-cross-runtime-subpath-coverage.py`).

## EN — Override path

There is **no per-PR config override** in the workflow — the gate is
intentionally non-negotiable for GA, mirroring Gate 3 (coherence, ship-blocker,
no override). To legitimately change what the gate accepts:

1. If a category genuinely should not exist under a runtime, **remove its bare
   export** from `package.json` (then it is no longer a graded category), or
2. Adjust `--min-bytes` in the CI step if the non-empty threshold must change
   (rare; document the reason), or
3. For an emergency local bypass while iterating, run the check with `--json`
   to inspect the exact failing entries and fix the build — do not edit the
   gate to pass.

Any change to the **detection logic** must be made in the canonical skill first
(see next section), then re-vendored here.

## EN — Canonical source & vendoring

The detection logic is **canonical in the B-PR1 skill**
`mosaic-cross-runtime-subpath-coverage-check` (VantageRegistry,
`get_skill_content`; `scripts/check.py`). The file at
`packages/mosaic/scripts/cross-runtime-subpath-coverage-check.py` is a
**vendored copy** for CI (CI cannot reach the skill at runtime).

**Keep in sync — do not edit logic in the vendored copy without updating the
skill.**

### Known deviation (must be reconciled upstream)

The canonical skill assumes a **category-prefixed** subpath layout
(`./forms/react`). `vantageos-mosaic` ships a **runtime-prefixed** layout
(`./react/forms`, with dist at `dist/react/forms.js`; see
`scripts/verify-build-parity.sh`). The vendored copy carries a single,
clearly-flagged adaptation — a `RUNTIME_PREFIXED` toggle that builds subpaths as
`./<runtime>/<cat>`. All other logic (discovery, exclusions, `--min-bytes`,
`--ga-mode`, `--json`, registry cross-check) is byte-for-byte the canonical
behaviour. Tracking item: the skill should gain a
`--layout {runtime-prefixed|category-prefixed}` flag so this vendored copy can
return to verbatim.

---

## FR — Ce que ce gate impose

Chaque **catégorie de composant « nue »** déclarée dans les `exports` de
`packages/mosaic/package.json` (ex. `./forms`, `./progress`, `./display`,
`./artifacts`, `./confirmation`, `./media`, `./input`) DOIT aussi être exportée
pour **les deux** runtimes :

- `./react/<catégorie>` → un `dist/react/<catégorie>.js` non vide
- `./preact/<catégorie>` → un `dist/preact/<catégorie>.js` non vide

« Non vide » signifie que l'artefact `dist/` construit existe et pèse au moins
`--min-bytes` octets (50 par défaut), ET que chaque fichier nommé par l'entrée
`exports` exporte au moins un symbole : le `.js` `import`, le `.d.ts` `types`
et, si l'entrée en déclare un, le `.cjs` `require` (formes CommonJS reconnues :
celles que tsup émet ici, `exports.NOM = …` et
`Object.defineProperty(exports, "NOM", …)`). Les commentaires, chaînes
littérales, gabarits et expressions régulières littérales sont masqués avant le
comptage : un texte `export` dans une chaîne n'est pas un export. Un fichier qui
n'exporte rien est signalé par son nom (`exports-zero-symbols (<fichier>)`,
`cjs-exports-zero-symbols (<fichier>)`, `cjs-file-not-found (<fichier>)`). Le gate inspecte les vrais fichiers
`dist/` nommés par la map `exports` — pas seulement la présence de la clé — donc
un stub vide ou une passe de build silencieusement perdue est détecté.

Catégories exclues (ce ne sont pas des catégories de composant) :
`.`, `./tokens`, `./server`, `./view-config`, `./streaming`, `./registry.yaml`.

Les barrels runtime nus `./react` et `./preact` ne sont pas non plus des
catégories, mais un consommateur les importe comme toute entrée : chacun de ceux
que la map `exports` déclare passe par la même vérification (Étape 4b), donc un
barrel vide (`export {};`) échoue en étant nommé, p. ex.
`[react] ./react — exports-zero-symbols (./dist/react/index.js)`.

Si PyYAML est disponible, le gate exécute aussi un **contre-contrôle registry**
optionnel (Étape 5) : chaque `category` déclarée dans
`packages/mosaic/registry.yaml` doit avoir ses clés `nue` + `/react` +
`/preact`. PyYAML n'est **pas** requis — sans lui le gate lit le registry avec
son lecteur intégré, donc l'Étape 5 s'exécute toujours ; un registry absent ou
illisible donne exit 2 sauf si `--skip-registry-check` est passé.

## FR — Pourquoi (le blocker GA v0.3.0)

Le blocker GA v0.3.0 d'origine : **6 composants fondation présents en export nu
mais absents de `/react` + `/preact`** — livrés en stubs vides silencieux. Le
type-check, le lint, les tests unitaires, et même `size-limit` (qui ne lit que
quelques fichiers d'entrée fixes) passaient tous. Les consommateurs important
`@vantageos/mosaic/react/<catégorie>` ne recevaient rien.

Ce gate est le fail-fast qui aurait attrapé ça : il parcourt **chaque**
catégorie nue et exige un artefact dist non vide pour les deux runtimes. Plus de
livraison de stub vide silencieux.

## FR — Comment il s'exécute en CI

Défini dans `.github/workflows/ci.yml` comme le job
**`cross-runtime-subpath-coverage`** (« Gate 4 — Cross-runtime subpath
coverage ») :

- `needs: build-parity-cross-runtime` (Gate 1).
- Construit `@vantageos/mosaic-tokens` puis `@vantageos/mosaic` pour que `dist/`
  existe.
- Exécute :
  ```bash
  python3 packages/mosaic/scripts/cross-runtime-subpath-coverage-check.py \
    --package-root packages/mosaic --ga-mode
  ```
- Code `0` = succès. Code `1` = échec (CI rouge) avec un diagnostic nommant
  chaque `composant × runtime` manquant et la raison. Code `2` = une entrée
  que le gate n'a pas pu lire, dont un arbre non construit (aucun des fichiers
  construits déclarés n'existe, le chemin dist est nommé — lancer le build
  d'abord). Un seul fichier construit manquant parmi d'autres présents reste
  un trou de couverture (code `1`).

`--ga-mode` supprime les clés d'export joker (`*`). `python3` est présent sur
`ubuntu-latest` ; **aucun `pip install` ajouté** — le fallback sans PyYAML
maintient la surface de dépendance Python à zéro.

Le gate est **additif** : il n'affaiblit ni ne remplace aucun gate existant. Il
est l'équivalent côté CI du hook B-PR2 npm-publish
(`enforce-cross-runtime-subpath-coverage.py`).

## FR — Chemin d'override

Il n'y a **pas d'override de config par PR** — le gate est volontairement non
négociable pour la GA (comme le Gate 3 coherence). Pour changer
légitimement ce que le gate accepte : retirer l'export nu de la catégorie de
`package.json`, ou ajuster `--min-bytes` (rare, documenter), ou inspecter via
`--json` puis corriger le build — ne pas éditer le gate pour le faire passer.

Tout changement de la **logique de détection** doit d'abord se faire dans le
skill canonique, puis être re-vendorisé ici.

## FR — Source canonique & vendoring

La logique est **canonique dans le skill B-PR1**
`mosaic-cross-runtime-subpath-coverage-check` (VantageRegistry). Le fichier
`packages/mosaic/scripts/cross-runtime-subpath-coverage-check.py` est une
**copie vendorisée** pour la CI. **Garder synchronisé — ne pas éditer la logique
ici sans mettre à jour le skill.** Déviation connue : layout runtime-préfixé
(`./react/forms`) vs canonique catégorie-préfixé (`./forms/react`) — toggle
`RUNTIME_PREFIXED` documenté en tête de fichier, à réconcilier upstream via un
flag `--layout`.
