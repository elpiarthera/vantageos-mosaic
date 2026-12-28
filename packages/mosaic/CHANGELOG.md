# Changelog

All notable changes to `@vantageos/mosaic` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Versioning follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### Added

- `smoke:config-view` now runs in CI (step `config-view-browser`) and covers the dark theme: axe with colour contrast on the list and the detail, and the table frame's horizontal scroll and sticky header as Chromium's cascade computes them. It also applies four mutations to the rendered view and fails if one of them goes unnoticed.
- `Diagram` (category `display`): process diagrams drawn by Mermaid from their source text, on their own subpaths `@vantageos/mosaic/react/diagram`, `@vantageos/mosaic/preact/diagram` (and the bare `@vantageos/mosaic/diagram`, React); `mermaid@^12` is an optional peer, so the root entry and the category entries never load it. Mermaid always runs with `securityLevel: "strict"` (labels are text, `click ... href` URLs are sanitised, no `click ... call` callback is bound), a `%%{init}%%` directive (or front matter) in the source cannot change `securityLevel`, `dompurifyConfig`, `themeCSS`, `themeVariables`, `fontFamily` or `altFontFamily` (colours and font come from the mosaic tokens) nor `arrowMarkerAbsolute`, and the returned SVG goes through a second DOMPurify pass before it is inserted. The source loads nothing: a label keeps its text and emphasis but no image, media, SVG or `style` attribute; a source whose shape image, actor icon or style statement (`classDef`, `style`, `linkStyle`, C4 `Update…Style`) names an address, relative ones included, is not drawn, and the view says why (`Diagram.error.remoteContent`); an image given as `data:` is drawn. There is no opt-in. Props are a strict Zod object — `source` (at most 20,000 characters), `title`, `ariaLabel`, `edit` (`{ tool, argument = "source" }`), `theme`, `loading`, `locale` — and an unknown key (a Mermaid config, a `securityLevel`) renders the error state. Colours follow the host theme through `@vantageos/mosaic-tokens` (Mermaid `base` theme variables, light from the token values, dark from the tokens.css custom properties) and the diagram re-renders on a source or theme change. A Mermaid parse error renders the error state with the parser's message. The source stays reachable without the SVG, in a labelled disclosure. With `edit` and the ext-apps `App` passed as `app`, the user edits the source and the view sends it to `edit.tool` through `useCallTool`, with pending and error states; on success the diagram re-renders from the source the tool returned in `structuredContent[edit.argument]`, or from the submitted source when the tool returns none. `diagramToMarkdown` is the text fallback: the title as a heading and the source in a ```mermaid fenced block. New i18n keys `Diagram.*` (EN + FR), shipped with the subpath like Chart's. / `Diagram` (catégorie `display`) : diagrammes de processus dessinés par Mermaid à partir de leur source, sur leurs propres sous-chemins, Mermaid en pair optionnel, toujours en `securityLevel: "strict"`, sans jamais rien charger depuis une adresse écrite dans la source (image, icône ou style : le diagramme n'est pas dessiné et la vue dit pourquoi), avec édition de la source renvoyée au serveur par `useCallTool` et repli markdown en bloc ```mermaid.
- `useToolContext(app)` in `@vantageos/mosaic/react/host` and `@vantageos/mosaic/preact/host`: a view knows where the tool call it renders stands. It returns `status` (`pending` | `ready` | `error` | `cancelled`), `partialInput` (the last partial arguments while the assistant is still streaming them, from `ontoolinputpartial`), `input` (`ontoolinput`), `result` (`ontoolresult`; `isError: true` gives `error`) and `error` (`{ kind: "tool-error" | "cancelled", message }`, raw host text, not for display). A new input after a terminal state starts a new pending cycle; a complete input that arrives after the result of a call that had none is attached to that call. The framework-neutral store is exported from both entries and from `@vantageos/mosaic/host`: `createToolContextStore`, `getToolContextStore` (one store per app; call it before `connect()` so nothing is missed before the first render), `reduceToolContext`, with the types `ToolContextSnapshot`, `ToolCallStatus`, `ToolCallError`, `ToolResultLike`, `ToolContextAppLike`. The store registers synchronously at creation and never replaces a handler set by someone else: on the ext-apps `App` it uses `addEventListener`; on an app with `on*` slots only it wraps the existing handler and calls it first. / `useToolContext(app)` dans `@vantageos/mosaic/react/host` et `@vantageos/mosaic/preact/host` : une vue sait où en est l'appel d'outil qu'elle affiche — `status` (`pending` | `ready` | `error` | `cancelled`), les derniers arguments partiels pendant que l'assistant les écrit, les arguments complets, le résultat (`isError: true` donne `error`) et l'erreur. Une nouvelle entrée après un état final ouvre un nouveau cycle. Le store indépendant du framework est exporté des deux entrées et de `@vantageos/mosaic/host` ; il s'enregistre à sa création et ne remplace jamais un gestionnaire posé par quelqu'un d'autre.
- Config view: while the tool call runs, the view shows a busy status ("Waiting for data", then "The tool is running" once arguments arrive); an `isError` result shows "The tool call failed" and a cancelled call shows "The tool call was cancelled", localized, never the raw error text. A successful result renders as before. New i18n keys `ConfigView.running`, `ConfigView.cancelled` (EN + FR). / Vue de configuration : pendant l'appel, un état occupé (« En attente des données », puis « L'outil s'exécute ») ; un résultat `isError` affiche « L'appel de l'outil a échoué », un appel annulé « L'appel de l'outil a été annulé », jamais le texte brut. Un résultat réussi s'affiche comme avant.
- `Chart` (category `display`): line, bar and pie charts drawn by Apache ECharts, on its own subpaths `@vantageos/mosaic/react/chart`, `@vantageos/mosaic/preact/chart` (and the bare `@vantageos/mosaic/chart`, React). It takes a documented SUBSET of the ECharts option — `title`, `legend.show`, `tooltip.trigger`, `xAxis`/`yAxis` (category or value), and 1-20 `line`/`bar`/`pie` series whose points are numbers or `{ name, value }` — validated by `ChartPropsSchema` with strict objects: an unknown key (a `formatter`, `dataZoom`, `markLine`, a link...) is refused and the view renders its error state; the option handed to ECharts is built by mosaic from the parsed value, never passed through. Colours come from `@vantageos/mosaic-tokens` (light from the JS tokens, dark from the `[data-theme="dark"]` custom properties of `tokens.css`) and are re-applied when the `theme` prop changes; the canvas follows its container through a `ResizeObserver`; the observer and the ECharts instance are disposed on unmount. Fullscreen goes through the host: pass `onRequestFullscreen` (from `useRequestDisplayMode`) and `displayMode`. The data is also in a visually hidden table, and `chartToMarkdown` renders the series as a markdown table for clients with no UI. EN and FR strings (`Chart.*`). `echarts@^6` is a new OPTIONAL peer dependency, needed only by the chart subpaths; the root and category entries do not load it (`dist/index.js` size unchanged). The ECharts lifecycle adapts the pattern of mcp-use/mcp-chart-builder (MIT), notice kept in `Chart.tsx`. / `Chart` (catégorie `display`) : graphiques en ligne, barres et secteurs rendus par Apache ECharts, sur leurs propres sous-chemins `/react/chart`, `/preact/chart` (et `/chart`, React). Il accepte un SOUS-ENSEMBLE documenté de l'option ECharts, validé strictement par `ChartPropsSchema` : une clé inconnue est refusée et la vue affiche son état d'erreur ; l'option transmise à ECharts est construite par mosaic, jamais relayée telle quelle. Couleurs issues de `@vantageos/mosaic-tokens`, réappliquées au changement de thème ; redimensionnement par `ResizeObserver` ; observateur et instance libérés au démontage ; plein écran via l'hôte (`onRequestFullscreen`, `displayMode`) ; données aussi dans un tableau visuellement masqué ; `chartToMarkdown` rend les séries en tableau markdown. `echarts@^6` est un nouveau peer OPTIONNEL, requis seulement par les sous-chemins chart ; la taille de `dist/index.js` ne change pas.
- `useCallTool` in `@vantageos/mosaic/react/host` and `@vantageos/mosaic/preact/host`: a view calls a server tool (action button, refresh) through the ext-apps `App` — or anything with `callServerTool` — and gets `{ call, data, error, isPending, reset }`. `call(name, args, { quiet? })` resolves with that call's own outcome, `{ ok: true, data }` or `{ ok: false, error }`, and never rejects. A tool's `isError` result, a thrown error, and a missing bridge each surface as a `ToolError` carrying `toolName`, `detail`, the raw `result` when `isError`, the `cause` when thrown, and a localized `message` (EN/FR, `options.locale`). The state follows the latest call only: an earlier call settling later never overwrites it, and an unmounted view is never updated. `useCallTool<MyTools>(app)` types `call` by tool name (arguments, `structuredContent`); untyped use stays open. The framework-neutral parts (`ToolError`, `runToolCall`, `createUseCallTool`, the types) are exported from `@vantageos/mosaic/host`. `ConfigList` and `ConfigDetail` call their tools through this same hook, with their behaviour unchanged, except that the no-bridge reason is now translated in French (new key `ConfigView.error.noBridge`). / `useCallTool` dans `@vantageos/mosaic/react/host` et `@vantageos/mosaic/preact/host` : une vue appelle un outil serveur (bouton d'action, rafraîchissement) via l'`App` ext-apps et obtient `{ call, data, error, isPending, reset }`. Un résultat `isError`, une erreur levée ou l'absence de pont deviennent un `ToolError` typé (outil, détail, résultat brut, message localisé EN/FR). L'état suit le dernier appel uniquement ; une vue démontée n'est jamais mise à jour. Une table d'outils (`useCallTool<MesOutils>(app)`) type `call` par nom d'outil. Les parties indépendantes du framework sont exportées depuis `@vantageos/mosaic/host`. `ConfigList` et `ConfigDetail` passent par ce même hook, sans changement de comportement, sauf la raison « aucun pont vers l'hôte », désormais traduite en français (nouvelle clé `ConfigView.error.noBridge`).
- `useViewState` and `<ModelContext>` in `@vantageos/mosaic/react/host` and `@vantageos/mosaic/preact/host`: what the user sees in a view is made visible to the assistant. `useViewState(app, key, initial)` returns `[state, setState]` (value or updater, like `useState`); the value is stored per `App`, shared by every component using the same key, kept when a component remounts, and sent to the host in `structuredContent.viewState` plus an assistant-only text block. `<ModelContext app? blocks>` declares the blocks a part of the view contributes (`textBlock`, `structuredContentBlock`); nested ones inherit the nearest `app` and compose in tree order (parent, then children, siblings in mount order), followed by the view state, into ONE `ui/update-model-context`; unmounting removes the blocks and re-emits. A block whose parent is missing, or whose parents form a loop, is composed at the root instead of being lost. Updates are coalesced: a burst of changes sends one update, changes made while an update is in flight send one follow-up with the latest composition, an unchanged composition sends nothing, and a refused update is sent again with the next change. Limit: ext-apps 2.0.4 offers no view-state persistence, so the state lives as long as the `App` instance (the view's iframe), not across a reload. The framework-neutral store (`viewModelContextStore`, `composeViewModelContext`, `createUseViewState`) is exported from `@vantageos/mosaic/host`. / `useViewState` et `<ModelContext>` dans `@vantageos/mosaic/react/host` et `@vantageos/mosaic/preact/host` : ce que l'utilisateur voit dans une vue devient visible pour l'assistant. `useViewState(app, clé, initial)` renvoie `[état, setÉtat]`, conservé par `App`, partagé entre les composants de même clé, préservé au remontage, et envoyé à l'hôte dans `structuredContent.viewState` et un bloc texte réservé à l'assistant. `<ModelContext app? blocks>` déclare les blocs d'une partie de la vue ; les `ModelContext` imbriqués se composent dans l'ordre de l'arbre, suivis de l'état de vue, en UN seul `ui/update-model-context` ; le démontage retire les blocs et réémet. Un bloc dont le parent manque, ou dont les parents forment une boucle, est composé à la racine au lieu d'être perdu. Les mises à jour sont regroupées : une rafale envoie une seule mise à jour, une composition inchangée n'envoie rien. Limite : ext-apps 2.0.4 n'offre aucune persistance d'état de vue ; l'état vit autant que l'instance `App` (l'iframe de la vue), pas au-delà d'un rechargement. Le store indépendant du framework est exporté depuis `@vantageos/mosaic/host`.
- `useViewTool(app, tool)` in `@vantageos/mosaic/react/host` and `@vantageos/mosaic/preact/host`: a view registers a tool the assistant can call while the component is mounted, so the assistant acts on the open view. `tool` is `{ name, title?, description, inputSchema, handler, annotations?, _meta?, jsonSchema? }`; `description` and `title` take a string or `{ en, fr }` (listed "EN / FR", the same in every locale). The host lists the tool with the JSON schema derived from its Zod `inputSchema` (draft 2020-12, through Standard JSON Schema, as the ext-apps `registerTool` does) and calls it through `tools/call`; the arguments are validated by Zod first: an invalid input is an `isError` result with a localized message (EN/FR, from the host locale) naming each issue, and the handler never runs. The handler receives Zod's output, typed from the schema, and returns a tool result, a text, or nothing; a throwing or rejecting handler is an `isError` result, never an uncaught error. The latest handler runs without re-registering on each render; the tool is re-registered only when its name or texts change, and removed on unmount. A second tool with the same name on the same app is refused by a thrown error (an error boundary sees it); the first stays. Once the host handshake is done, changes are announced by ONE `notifications/tools/list_changed` per tick (`sendToolListChanged`), only when the listed set changed; the app must be created with `{ tools: { listChanged: true } }`. The framework-neutral registry is exported from `@vantageos/mosaic/host`: `getViewToolRegistry(app)` (one per app, installed on `onlisttools` / `oncalltool`; call it before `connect()`), `createViewToolRegistry`, `createUseViewTool`, with `subscribe` / `getSnapshot`. The config view's list tools (`list_sort`, `list_filter`, ...) now live in this same registry, with their names, schemas and results unchanged; a thrown error in one of them now reads "The tool call failed: <reason>" and an unknown tool is answered in the host's language (new keys `ConfigView.error.unknownTool`, `ConfigView.error.invalidToolInput`). / `useViewTool(app, outil)` dans `@vantageos/mosaic/react/host` et `@vantageos/mosaic/preact/host` : une vue enregistre un outil que l'assistant peut appeler tant que le composant est monté, pour agir sur la vue ouverte. L'hôte le liste avec le schéma JSON dérivé de son `inputSchema` Zod et l'appelle via `tools/call` ; les arguments sont d'abord validés par Zod : une entrée invalide donne un résultat `isError` avec un message localisé (EN/FR) qui nomme chaque problème, et le gestionnaire ne s'exécute pas. Le gestionnaire reçoit la sortie de Zod, typée par le schéma ; une erreur levée donne un résultat `isError`, jamais une erreur non rattrapée. Le dernier gestionnaire s'exécute sans réenregistrement à chaque rendu ; l'outil est retiré au démontage. Un second outil du même nom sur la même app est refusé par une erreur levée ; le premier reste. Après la poignée de main avec l'hôte, les changements sont annoncés par UNE seule notification `tools/list_changed` par tick. Le registre indépendant du framework est exporté depuis `@vantageos/mosaic/host` (`getViewToolRegistry`, `createViewToolRegistry`, `createUseViewTool`). Les outils de liste de la vue de configuration passent par ce même registre, noms, schémas et résultats inchangés ; une erreur levée s'y lit désormais « L'appel de l'outil a échoué : <raison> » et un outil inconnu est signalé dans la langue de l'hôte (nouvelles clés `ConfigView.error.unknownTool`, `ConfigView.error.invalidToolInput`).

### Fixed

- The root entry's declarations no longer name rxjs, an optional peer: a React consumer without it compiles with `skipLibCheck: false`. `StreamingTableView`'s `rows$` and `useStreamingHydration` take any object with an Observable's `subscribe`, so an rxjs `Observable` still fits, unchanged. Gate 2 now compiles the packed declarations in each consumer.
- The Preact entries' declarations name Preact, like their code. They named `react` and `react/jsx-runtime`, which a Preact consumer does not have: every component was `any`, or failed to compile with `skipLibCheck: false`. A wrong prop that went unseen is now reported.

- Config view: the table header text uses the foreground token. The muted one reached 4.34:1 on the header surface in the light theme, under the 4.5:1 of WCAG AA.

- The registry drift check (`scripts/mosaic-registry-drift-check.mjs`, CI step `registry-drift`) has three outcomes: exit 0 clean, exit 1 a real drift, exit 2 an input it could not read. A missing, unreadable or invalid `registry.yaml`, `package.json` (including one with no `version`), `src/components` directory, registered schema file, or `mosaic-i18n` `en.json` / `fr.json` now prints `registry-drift: COULD-NOT-JUDGE — <file>: <reason>` and exits 2, where it threw an uncaught exception or was reported as a drift (exit 1); any unexpected error is caught the same way. The version message names the line the `version` key is on (it always said `registry.yaml:1:`), or the file alone when the key is absent. Registry messages name the file by its repo path (`packages/mosaic/registry.yaml:<line>:`). A `--package-root <dir>` option points the check at another tree; with no argument it checks this package as before. / Le contrôle de dérive du registre a trois issues : 0 propre, 1 dérive réelle, 2 entrée illisible. Un `registry.yaml`, `package.json`, répertoire `src/components`, fichier de schéma enregistré ou fichier de locale `en.json` / `fr.json` absent, illisible ou invalide affiche `registry-drift: COULD-NOT-JUDGE — <fichier> : <raison>` et sort en 2, au lieu d'une exception non rattrapée ou d'une dérive (1). Le message de version nomme la ligne réelle de la clé `version`, ou le fichier seul quand la clé est absente.

- Config view markdown fallback (`configToMarkdown`, list): the "more results" line inserts the paging cursor and `paging.cursorArg` verbatim. Both were spliced into the i18n template with a string replacement, so `$&`, `$'`, `` $` `` and `$$` in a server cursor (or in the configured argument name) were expanded by `String.prototype.replace` and the cursor the model was told to send back came out corrupted; they now go through replacer functions. / Repli markdown de la vue de configuration (`configToMarkdown`, liste) : la ligne « Résultats suivants » insère le curseur de pagination et `paging.cursorArg` tels quels. Ils étaient insérés dans le gabarit i18n par un remplacement de chaîne, si bien que `$&`, `$'`, `` $` `` et `$$` d'un curseur serveur (ou du nom d'argument configuré) étaient interprétés par `String.prototype.replace` et le curseur à renvoyer à l'outil était altéré ; ils passent désormais par des fonctions de remplacement.

- `@vantageos/mosaic/react` and `@vantageos/mosaic/preact` export the components. Both were `export {};` skeletons although `package.json` exported them, so `import { ProgressBar } from "@vantageos/mosaic/react"` got nothing. Each now re-exports the `progress`, `input`, `display`, `artifacts`, `confirmation` and `media` category barrels and the `host` hooks of its runtime (130 exports each; `dist/react/index.js` 219,254 bytes, 49,841 gzipped). `forms`, `chart` and `diagram` are not re-exported: their entries import `react-hook-form` + `@hookform/resolvers`, `echarts` and `mermaid`, optional peers, so the barrel would throw `ERR_MODULE_NOT_FOUND` for a consumer with only the README's install line; import them from `/react/forms`, `/react/chart`, `/react/diagram` (or the `/preact/*` equivalents). The names two categories share (`StatusBadge`, `StatusBadgePropsSchema`, `validateStatusBadgeProps`, in `display` and `media`) are the same binding, so there is no ambiguous re-export. Gate 4 no longer excludes `./react` and `./preact`: an empty bare runtime barrel fails by name. Gate 2 gains an exports probe that imports every key of the packed `exports` map in a react + react-dom consumer, where each key loads with at least one export or is refused for the optional peer its built entry imports, then in a consumer with those peers, where every key loads; `./registry.yaml` and `./server/config-view.html` are not JS and are skipped with that reason printed. / `@vantageos/mosaic/react` et `@vantageos/mosaic/preact` exportent les composants : ces deux entrées étaient des squelettes `export {};` bien que `package.json` les exporte. Chacune réexporte désormais les barrels de catégorie `progress`, `input`, `display`, `artifacts`, `confirmation`, `media` et les hooks `host` de son runtime. `forms`, `chart` et `diagram` restent sur leurs propres sous-chemins, car ils chargent des peers optionnels (`react-hook-form` + `@hookform/resolvers`, `echarts`, `mermaid`). Gate 4 n'exclut plus `./react` et `./preact` : un barrel runtime vide échoue en étant nommé. Gate 2 importe chaque clé de la map `exports` du tarball empaqueté, sans puis avec les peers optionnels.

- Gate 4 (`scripts/cross-runtime-subpath-coverage-check.py`) closes two holes that let an empty runtime entry pass. `export` text inside a string literal (`'…'`, `"…"`, `` `…` ``, including a template's `${…}`) no longer counts as an export: comments, strings, templates and regex literals are masked by one left-to-right scanner before counting, so a `//` inside a string is not a comment and a quote inside a comment is not a string; such an entry is reported `exports-zero-symbols (<file>)`. The `require` (`.cjs`) entry of each runtime subpath is now checked too: it must exist (`cjs-file-not-found (<file>)`) and export at least one symbol (`cjs-exports-zero-symbols (<file>)`), in the CommonJS forms tsup emits in this package (`exports.NAME = …`, `Object.defineProperty(exports, "NAME", …)`; the `__esModule` marker is not a symbol); any other form counts 0 and is reported by name. Minified ESM (`export{a as b}`, `export type{T}`) is now counted. / Gate 4 ferme deux trous qui laissaient passer une entrée vide : un texte `export` dans une chaîne littérale ne compte plus comme export (commentaires, chaînes, gabarits et expressions régulières sont masqués avant le comptage), et l'entrée `require` (`.cjs`) de chaque sous-chemin runtime est désormais vérifiée (existence et au moins un symbole exporté, dans les formes CommonJS que tsup émet ici) ; l'ESM minifié est désormais compté.
- Gate 4 (`scripts/cross-runtime-subpath-coverage-check.py`) exits 2, not 1, on an unbuilt tree. When none of the built files the checked entries declare exists (no `dist/` at all, or a `dist/` holding none of them), the build never ran: the gate prints `ERROR: built tree not found: dist directory <path> does not exist` (or `holds none of the N declared built files`) and exits 2, the code for an input it could not read, where it exited 1 with every entry named `file-not-found`, the code of a real coverage gap. One built file missing among present ones is still a gap of a build that did run: exit 1, naming that entry. / Gate 4 sort en 2, et non plus en 1, sur un arbre non construit. Quand aucun des fichiers construits déclarés par les entrées vérifiées n'existe (pas de `dist/`, ou un `dist/` qui n'en contient aucun), le build n'a pas tourné : la porte affiche `ERROR: built tree not found: dist directory <chemin> …` et sort en 2, le code d'une entrée illisible, alors qu'elle sortait en 1 en nommant chaque entrée `file-not-found`, le code d'un vrai trou de couverture. Un seul fichier construit manquant parmi des fichiers présents reste un trou d'un build qui a tourné : sortie 1, en nommant cette entrée.
- Gate 2 (`e2e/peer-resolution/exports-probe.mjs`) holds the peer-free promise of `@vantageos/mosaic`, `/react` and `/preact`. The exports probe accepted a refusal for any key whose built imports name an absent peer, so a `./react` barrel that started importing `react-hook-form` was reported `refused-without-peer` and the gate stayed green, while a consumer with the README's React install line could no longer import it. The promise now lives in one place, the new `vantageos.peerFree` field of `package.json` (`{ ".": ["react", "react-dom"], "./react": ["react", "react-dom"], "./preact": ["preact"] }`), read from the packed tarball: a contract key whose built entry imports another peer fails, naming the key and the peer; a contract key must load in the consumer holding only its contract peers (`.` and `./react` in the react + react-dom consumer, `./preact` in the preact-only consumer, which now runs the probe too); and a final coverage step fails, by name, on any contract key no such consumer loaded. A missing or malformed field, a contract key absent from the exports map, or a contract peer that is not a declared peer exits 12, naming it. The root-entry Vitest check reads the root's allowed peers from the same field. / Gate 2 tient la promesse « sans autre peer » de `@vantageos/mosaic`, `/react` et `/preact`. La sonde des exports acceptait un refus pour toute clé dont les imports construits nomment un peer absent : un barrel `./react` qui se mettait à importer `react-hook-form` était classé `refused-without-peer` et la porte restait verte, alors qu'un consommateur installant la ligne React du README ne pouvait plus l'importer. La promesse vit désormais à un seul endroit, le nouveau champ `vantageos.peerFree` du `package.json`, lu dans le tarball empaqueté : une clé du contrat dont l'entrée construite importe un autre peer échoue en nommant la clé et le peer ; une clé du contrat doit se charger dans le consommateur qui ne détient que ses peers (`.` et `./react` avec react + react-dom, `./preact` dans le consommateur preact seul, qui exécute désormais la sonde) ; une dernière étape échoue, en la nommant, sur toute clé du contrat qu'aucun de ces consommateurs n'a chargée. Un champ absent ou mal formé, une clé absente de la table `exports` ou un peer non déclaré sortent en 12 en le nommant. Le test Vitest de l'entrée racine lit les peers autorisés de la racine dans ce même champ.
- `MultiSelect` and `Select` (React and Preact) render every built-in string through `t(key, locale)` and take a `locale` prop (`"en"` | `"fr"`, default `"en"`); they hard-coded English before. `MultiSelect`: placeholder default (`MultiSelect.placeholder`), selected count (new key `MultiSelect.selectedCount`, `{n} selected` / `{n} sélectionné(s)`), search label (new key `MultiSelect.search.ariaLabel`), empty text (`MultiSelect.empty`) and chip-remove label (`MultiSelect.aria.removeChip`). `Select`: search placeholder (`Select.search.placeholder`), search label (new key `Select.search.ariaLabel`) and empty text (`Select.empty`). In English the empty text now reads "No options available" (was "No options") and the `MultiSelect` placeholder default "Select options…" (was "Select…"), the values the registry already declared for these keys. / `MultiSelect` et `Select` (React et Preact) résolvent toutes leurs chaînes intégrées par `t(clé, locale)` et acceptent une prop `locale` (`"en"` | `"fr"`, `"en"` par défaut) ; elles étaient codées en dur en anglais. Nouvelles clés `MultiSelect.selectedCount`, `MultiSelect.search.ariaLabel`, `Select.search.ariaLabel` (EN + FR). En anglais, le texte de liste vide devient « No options available » et le texte indicatif par défaut de `MultiSelect` « Select options… », valeurs déjà déclarées au registre.

- A Next.js App Router Server Component can import and render mosaic's React components. The built files carried no `"use client"` (esbuild drops module-level directives from bundled sources), so a Server Component rendering a hook-using component failed at prerender with `TypeError: useState is not a function`. The React entries — the root `@vantageos/mosaic`, the category entries (`/progress`, `/input`, `/display`, `/artifacts`, `/confirmation`, `/media`, `/forms`) and every `/react/*` — now ship `"use client";` as their first line, in ESM and CJS. `/preact/*`, `/view-config`, `/server`, `/server/*`, `/streaming`, `/host` and `/tokens` carry no directive, so server code keeps calling them. In a Server Component the validators and schemas exported by a React entry are client references and cannot be called; validate a view config on the server with `/view-config`. Gate 6 (`e2e/rsc-client-boundary/run-next-build.sh`) builds a Next.js app whose Server Component imports these entries. / Un Server Component Next.js (App Router) peut importer et rendre les composants React de mosaic : les entrées React (racine, entrées de catégorie et `/react/*`) portent désormais `"use client";` en première ligne, en ESM et CJS ; `/preact/*`, `/view-config`, `/server*`, `/streaming`, `/host` et `/tokens` n'en portent pas. Dans un Server Component, les validateurs et schémas d'une entrée React sont des références client et ne peuvent pas être appelés ; valider une configuration de vue côté serveur avec `/view-config`.

- Accessibility (react-doctor 0.2.11 audit, Accessibility category). `MultiSelect`: a keyboard user can now pick an option — focus stays on the combobox trigger, which drives the open listbox through `aria-activedescendant` (ArrowDown/ArrowUp move, Enter selects, Escape closes); before, those keys reached only the listbox, which the keyboard could never focus. When a selection shrinks the list, the active option is clamped to the new last option, so `aria-activedescendant` always names an option that exists and Enter keeps selecting. `aria-multiselectable` moves off the combobox (ARIA 1.2 does not support it there) and stays on the listbox. `ConfirmDialog` and `TokenDisplayOnceModal`: Escape pressed with focus on a button inside the dialog now calls `onCancel` / `onClose`; an inner wrapper stopped the keydown, so the browser closed the dialog natively without telling the parent. `ProgressBar`: no longer a tab stop (`tabIndex` removed) — a progress bar is read, not operated. Findings that are deliberately right carry a `react-doctor-disable-next-line` comment with the reason at the site. / Accessibilité (audit react-doctor 0.2.11, catégorie Accessibilité). `MultiSelect` : un utilisateur clavier peut désormais choisir une option — le focus reste sur le déclencheur combobox, qui pilote la liste ouverte via `aria-activedescendant` (flèches pour se déplacer, Entrée pour sélectionner, Échap pour fermer) ; auparavant ces touches n'atteignaient que la liste, que le clavier ne pouvait jamais focaliser. Quand une sélection raccourcit la liste, l'option active est ramenée à la nouvelle dernière option : `aria-activedescendant` désigne toujours une option existante et Entrée continue de sélectionner. `aria-multiselectable` quitte la combobox (non pris en charge par ARIA 1.2) et reste sur la liste. `ConfirmDialog` et `TokenDisplayOnceModal` : Échap pressé avec le focus sur un bouton de la boîte de dialogue appelle désormais `onCancel` / `onClose` ; un conteneur interne bloquait l'événement, et le navigateur fermait la boîte sans prévenir le parent. `ProgressBar` : n'est plus un arrêt de tabulation (`tabIndex` retiré) — une barre de progression se lit, elle ne s'actionne pas. Les signalements volontairement conservés portent à l'endroit concerné un commentaire `react-doctor-disable-next-line` avec la raison.

- `FieldArray` (React and Preact) aria-labels follow the locale. `buildRemoveAriaLabel(name, index, locale?)`, `buildAddAriaLabel(name, locale?)` and `buildListAriaLabel(name, locale?)` build their text through `t(key, locale)`; they composed English by hand, so a French host got "Remove vars item 1". `FieldArray` takes a `locale` prop (`"en"` | `"fr"`, default `"en"`) for its list label. The keys `FieldArray.aria.removeItem`, `FieldArray.aria.addItem` and `FieldArray.aria.list` gain placeholders: `Remove {name} item {n}` / `Supprimer l'élément {n} de {name}`, `Add {name} item` / `Ajouter un élément à {name}`, `{name} items` / `Éléments de {name}`. English output is unchanged. The field name is inserted by a replacer function, so `$&`, `$'`, `$$` or `{n}` in a name stay verbatim. / Les aria-labels de `FieldArray` (React et Preact) suivent la locale : `buildRemoveAriaLabel`, `buildAddAriaLabel` et `buildListAriaLabel` acceptent une `locale` et passent par `t(clé, locale)` ; ils composaient l'anglais à la main, si bien qu'un hôte français recevait « Remove vars item 1 ». `FieldArray` accepte une prop `locale` (`"en"` par défaut) pour l'étiquette de liste. Les clés `FieldArray.aria.*` gagnent les variables `{name}` et `{n}` ; la sortie anglaise est inchangée. Le nom du champ est inséré tel quel (`$&`, `$'`, `$$`, `{n}` compris).

### Security

- `createPostMessageObservable` (`@vantageos/mosaic/streaming`) accepts a `mosaic.stream.chunk` message only from the host: `event.source` must be `window.parent`. Before, any frame or window could inject chunks into the stream. An optional `createPostMessageObservable({ allowedOrigins })` also requires `event.origin` to be listed; the no-argument call keeps working, with no origin filter. A host that posted chunks from anywhere other than the parent window must post them from the parent. / `createPostMessageObservable` (`@vantageos/mosaic/streaming`) n'accepte un message `mosaic.stream.chunk` que de l'hôte : `event.source` doit être `window.parent`. Auparavant, n'importe quel cadre ou fenêtre pouvait injecter des fragments dans le flux. Option `allowedOrigins` pour exiger aussi l'origine ; l'appel sans argument reste valide, sans filtre d'origine.

### Changed

- Publishing no longer runs the test suite on the publishing host. `prepublishOnly` now first runs `scripts/check-boat-proof.mjs`, which refuses the publish unless `BOAT_PROOF` names a saved Boat log whose last `BOAT <sha> exit=<n>` line is the current `HEAD` with exit 0, showing pnpm's `> @vantageos/mosaic@<version> publish:proof` banner, on a clean working tree. Produce the log with `boat-test-run <checkout> <HEAD sha> -- bash -c 'pnpm install --frozen-lockfile && pnpm --filter @vantageos/mosaic-tokens build && pnpm --filter @vantageos/mosaic run publish:proof' > <log> 2>&1`, then publish with `BOAT_PROOF=<log>` set; the refusal prints this command. `publish:proof` runs build, tests and size-limit. The Eta gate (`ETA_APPROVED_TASK_ID`) is unchanged. The log is not authenticated: a hand-assembled log (a copied banner plus a `BOAT` line from a trivial run) passes, since `boat-test-run` does not print the command it ran, so the check stops an accidental publish, not a deliberate one. / La publication ne lance plus les tests sur l'hôte qui publie. `prepublishOnly` exécute d'abord `scripts/check-boat-proof.mjs`, qui refuse la publication sauf si `BOAT_PROOF` désigne un journal Boat enregistré dont la dernière ligne `BOAT <sha> exit=<n>` porte le `HEAD` courant avec le code 0, montre la bannière pnpm `> @vantageos/mosaic@<version> publish:proof`, sur un arbre de travail propre. Produire le journal avec la commande `boat-test-run` ci-dessus (le refus l'affiche), puis publier avec `BOAT_PROOF=<journal>`. `publish:proof` lance build, tests et size-limit. La porte Eta (`ETA_APPROVED_TASK_ID`) ne change pas. Le journal n'est pas authentifié : un journal assemblé à la main (une bannière copiée et une ligne `BOAT` issue d'une exécution triviale) passe, car `boat-test-run` n'affiche pas la commande exécutée ; la vérification empêche une publication accidentelle, pas une publication délibérée.

### Tests

- `createPostMessageObservable({ allowedOrigins })` (`@vantageos/mosaic/streaming`): the exact-origin contract is now pinned by a test. With `allowedOrigins: ["https://host.example"]`, a chunk from `window.parent` whose origin extends the listed one (`https://host.example.evil.com`), is a strict prefix of it (`https://host.exampl`), or differs in port (`https://host.example:8443`) or scheme (`http://host.example`) is ignored, and `https://host.example` itself is emitted. A comparison loosened to a prefix or substring match now fails the suite; the source is unchanged. / `createPostMessageObservable({ allowedOrigins })` (`@vantageos/mosaic/streaming`) : le contrat de correspondance exacte de l'origine est désormais verrouillé par un test. Avec `allowedOrigins: ["https://host.example"]`, un fragment venant de `window.parent` dont l'origine prolonge celle listée (`https://host.example.evil.com`), en est un préfixe strict (`https://host.exampl`), ou diffère par le port (`https://host.example:8443`) ou le schéma (`http://host.example`) est ignoré, et `https://host.example` lui-même est émis. Une comparaison relâchée en correspondance par préfixe ou sous-chaîne fait désormais échouer la suite ; le code source est inchangé.

## [0.13.1] — 2026-12-24

### Security

- `dompurify` is 3.5.2 (was 3.4.17, named by two advisories on the `SAFE_FOR_TEMPLATES` option). Mosaic does not use that option, so its sanitised output was not affected; the exact version it pins put the alert in every install. / `dompurify` passe en 3.5.2 (3.4.17 est visé par deux avis de sécurité sur l'option `SAFE_FOR_TEMPLATES`). Mosaic n'utilise pas cette option : son contenu assaini n'était pas touché, mais la version exacte qu'il impose faisait remonter l'alerte dans chaque installation.

## [0.13.0] — 2026-11-24

### Fixed

- A React consumer without rxjs can import the root entry. `@vantageos/mosaic` loaded rxjs at runtime (through `createPostMessageObservable`), so `import "@vantageos/mosaic"` threw `ERR_MODULE_NOT_FOUND: Cannot find package 'rxjs'` although rxjs is an optional peer. The root now loads no optional peer other than react and react-dom. / Un consommateur React sans rxjs peut importer l'entrée racine : elle ne charge plus rxjs, qui est un peer optionnel.

### Changed (breaking)

- `createPostMessageObservable` moved from the root entry to the new entry `@vantageos/mosaic/streaming` (same function, same rxjs `Observable` return type). Migrate with `import { createPostMessageObservable } from "@vantageos/mosaic/streaming"` and install `rxjs@^7.8.0`. `MOSAIC_STREAM_CHUNK_TYPE`, `postSizeChanged` and `startSizeReporting` stay in the root; `MOSAIC_STREAM_CHUNK_TYPE` is also exported from `/streaming`. / `createPostMessageObservable` quitte l'entrée racine pour la nouvelle entrée `@vantageos/mosaic/streaming` (même fonction) ; installer `rxjs@^7.8.0` pour l'utiliser.

## [0.12.1] — 2026-11-23

### Fixed

- A server-only npm consumer no longer installs react and react-dom: `@tanstack/react-virtual` (whose peer is react) was a hard dependency, imported as an external specifier by the built `display` and `index` entries. It is now bundled into the React and Preact builds (inside the Preact build its react imports map to preact/compat) and moved to devDependencies; no built file imports it any more. / Un consommateur npm côté serveur n'installe plus react ni react-dom : `@tanstack/react-virtual` (dont le peer est react) est désormais embarqué dans les builds React et Preact et déplacé en devDependencies.

## [0.12.0] — 2026-11-20

### Added

- New entry `@vantageos/mosaic/view-config`: the view-config parser (`parseViewConfig`, `assertViewConfig`, `ViewConfigError`, `ViewConfigSchema`, types `ViewConfig`, `ListViewConfig`, `DetailViewConfig`, `ViewConfigRowAction`, `ViewConfigSection`, `ConfigToolResult`, `ConfigViewBridge`) with no UI runtime: its built file and its declarations import `zod` only, so an MCP server can validate the config it serves without installing react, react-dom or preact. `@vantageos/mosaic/display` still exports the same objects. / Nouvelle entrée `@vantageos/mosaic/view-config` : le parseur de configuration de vue sans runtime d'interface (seule dépendance `zod`), pour qu'un serveur MCP valide sa configuration sans installer react ; `@vantageos/mosaic/display` exporte toujours les mêmes objets.

## [0.11.2] — 2026-11-20

### Fixed

- Config view: the host colour scheme is applied once `connect()` resolves. The ext-apps `App` holds the host context only after the `ui/initialize` handshake and fires no `onhostcontextchanged` for it, so the scheme read before `connect()` was always empty and the view fell back to `prefers-color-scheme`: a dark host could render the view light until its next context change. The test mock now returns the context only after connect, as the real App does.

## [0.11.1] — 2026-11-19

### Changed
- The theme-document parser (`parseThemeDocument`, `ThemeError`, `themeToCss`, `THEME_TOKEN_NAMES`, types `ThemeDocument` and `ThemeIssue`) now lives in `@vantageos/mosaic-tokens`, which has no runtime dependency, so a server can validate a theme without depending on `@vantageos/mosaic`. Mosaic re-exports the same objects under the same names: `@vantageos/mosaic/server/config-view` imports keep working unchanged, with the same accept/refuse behaviour and the same issue messages. / Le parseur de thème est déplacé dans `@vantageos/mosaic-tokens` (aucune dépendance d'exécution) ; mosaic le ré-exporte sous les mêmes noms, comportement et messages inchangés.

### Fixed
- Theme per deployment: a `"__proto__"` key inside `light` or `dark` was silently dropped from the parsed theme; it is now refused as `unknown token __proto__`, like any other name outside the naming contract. / Une clé `"__proto__"` dans un bloc de thème était ignorée en silence ; elle est désormais refusée comme jeton inconnu.

## [0.11.0] — 2026-11-18 — theme per deployment, model-drivable lists

Minor. Additive: a result without `_meta.theme` renders exactly as in 0.10.0, and a host that never calls the app tools sees the same view.

### Added
- **Theme per deployment, as data**: tool result `_meta.theme` is a token-override document (`{ schemaVersion: 1, name?, light?, dark? }`, keys from the `@vantageos/mosaic-tokens` naming contract). One parser, `parseThemeDocument` (typed `ThemeError` with `issues[]` naming every bad token), refuses an unknown token, an injection-shaped value and a malformed colour; the config view applies a valid theme as ONE `<style data-mosaic-theme>` (light on `:root`, dark under `[data-theme="dark"]`), replaced on a new theme and removed when a result carries none. An invalid theme applies nothing. No theme: the default look, unchanged. `createConfigViewToolResult` accepts `theme`; `ThemeError`, `parseThemeDocument` and the `ThemeDocument` type are exported from `@vantageos/mosaic/server/config-view`.
- Model-drivable lists (MCP Apps app tools). The config view registers a constant set of seven tools
  (`list_sort`, `list_filter`, `list_clear_filter`, `list_select`, `list_clear_selection`,
  `list_describe`, `list_open_selected`) so the model can sort, filter and select the open list and
  run the view's row action on the selection, updating the view in place with no server call. Hosts
  that never call the tools, or cannot take them, see the same view as before. The selection column
  appears once a tool selects rows. The new state is also sent with `ui/update-model-context`.

### Fixed
- Theme per deployment: `themeToCss` emitted light on `:root` and dark under `[data-theme="dark"]`, equal specificity on the same `<html>`, with the theme `<style>` last — so a light-only theme painted its light overrides over the mosaic dark defaults in a dark host. Light is now `:root:not([data-theme="dark"])` and dark `:root[data-theme="dark"]` (both beat the tokens' selectors, neither matches the other scheme). / Thème par déploiement : un thème clair seul écrasait les valeurs sombres par défaut dans un hôte sombre ; chaque bloc est désormais limité à son schéma.

---

## [0.10.0] — 2026-11-17 — a server can make its locale authoritative (opt-in)

Minor. Additive: a server that does not opt in behaves exactly as in 0.9.0 (host locale, else `_meta.locale`, else `en`).

### Added
- Tool result `_meta.localeAuthority?: "host" | "server"`. `"server"`: `_meta.locale` (`"fr"` | `"en"`) wins over the host's locale, for a client deployment whose staff read one language whatever the host UI shows. Absent, `"host"` or any other value: the 0.9.0 order. `"server"` with a missing or invalid `_meta.locale` falls back to the 0.9.0 order, never fails.
- `createConfigViewToolResult` accepts `localeAuthority` and puts it in `_meta` when given.
- Dates in table and list cells render, for locale `fr`, as dd/mm/yyyy (`31/12/2026`) via `formatValue(value, format, locale, "cell")` / `columnText`; `en` cells and every detail view keep `dateStyle: "medium"` (UTC).

### Fixed
- Config view: "Load more" resends the arguments that produced the list it pages, for every list in the view history (a list opened by a row action used to send the cursor alone and was refused `invalid_cursor`). A refused page restarts the list from its first page with a localized notice (`ConfigList.paging.restarted`) instead of showing the raw tool error.

---

## [0.9.0] — 2026-11-01 — the config view speaks the host's language and looks designed

Minor. Every config valid in 0.8.0 renders; what changes is the view's locale order and its look.

### Changed
- **Locale: the host's first.** The config view now takes the host context's locale (it knows the person's language) before the locale a server echoes in `_meta`, then `en`. A server that receives no locale from its host echoes its default `en`; measured live in claude.ai, a French user saw English headers on Lojii's list. A server locale still applies when the host gives none.
- **Design from the mosaic tokens.** `config-view.css` imports `@vantageos/mosaic-tokens/css` (inlined into the single file at build, no network). The list sits in a framed card that scrolls sideways inside itself on a narrow viewport. The header row is sticky on the muted surface, in small uppercase. Rows have token-coloured separators and a hover. Figures use tabular numbers; actions, alerts and the detail grid use the same tokens.

### Added
- **The host's theme is applied** to the document (`data-theme="light"|"dark"`) from the host context at start and on every host context change, so the tokens switch with Claude's light or dark mode; with no host theme, `prefers-color-scheme` decides.

### Fixed
- `registry.yaml` `version` was a hand-typed `"0.3.0-alpha.1"` while the package is `0.8.0` (the file ships in the tarball and is exported as `./registry.yaml`). It now reads `"0.8.0"`, and `scripts/mosaic-registry-drift-check.mjs` (CI step `registry-drift`) fails when it differs from `package.json` `version` or is missing, naming both values — a release that bumps the package without the registry goes red.

---

## [0.8.0] — 2026-10-29 — a Detail view reads the payload root

Additive minor. Every config valid in 0.7.0 that rendered keeps rendering the same way.

### Added
- **`dataPath: "$"` on a Detail config** (`view-config/1`): the token selects the whole payload (the tool's `structuredContent`), so a tool whose figures sit at the root needs no duplicated record. An object at the root is one record, an array the chooser; `ConfigDetail` and `configToMarkdown` render a root record exactly like the same record under a named path. A root that is not a record is refused as `$: not a record or a list of records`.

### Changed
- **A List config with `dataPath: "$"` is refused at validation**, naming the field and the reason (`dataPath: "$" (the whole payload) is a Detail-only dataPath; a list reads its rows under a named path`). In 0.7.0 the schema accepted it and the view failed later on the data (`$: not a list`); no such config could ever render.
- `"$"` is not a JSONPath: `"$.x"` stays an ordinary key path, and every other path field (columns, fields, tables, totals, paging, `when`) is unchanged.

---

## [0.7.0] — 2026-10-29 — config-driven List and Detail MCP App views

Additive minor. Existing `key` / `type` / `render` behaviour of `TableView` is unchanged when the new fields are absent.

### Added
- **`ConfigList` and `ConfigDetail`** (display, React + Preact barrels, FR + EN): generic views driven by a view config (`view-config/1`: `kind` `list` | `detail`, labels with `en` + `fr`, `dataPath`, columns / sections, formats, `defaultSort`, `paging` through a cursor, `rowActions`, `totals` + `totalsScope`, `emptyMessage`). The config is validated at runtime (`ViewConfigSchema`, `parseViewConfig`, `assertViewConfig`, `ViewConfigError`); an invalid config or a payload that does not match renders a visible `role="alert"` refusal naming the problem. Paging and row actions call the bridge (`callServerTool`); an action marked `disabled` renders disabled; an action whose argument cannot be resolved is refused, not sent. Beyond the draft schema: optional `rowActions[].disabled`, and unknown keys are refused.
- **`DetailView`** (G1): description list with sections, labelled fields and a nested `TableView`; `detailViewToMarkdown`; registry entry `a11yLevel: WCAG-AA`.
- **`TableView` `ColumnDef.path` and `ColumnDef.format`** (G2) plus `rowKey`: nested dotted paths and the formats `text`, `date`, `money`, `percent`, `number`, `boolean`, `enum`, `count`, `join` (`formatValue`, `ColumnFormatSchema`). Sorting reads the raw value (money / number / percent / count sort as numbers). A column cannot be both `sensitive` and carry a `path` (the secret split reads the flat key).
- **`configToMarkdown(viewConfig, payload, locale)`**: the A-1 fallback for both kinds (loud on an invalid config).
- **Single-file view** (G3): `dist/config-view.html` (Vite + vite-plugin-singlefile, Preact, ext-apps `App`, `ontoolresult` registered before `connect`, no network, no storage, no `window.parent` in the authored source) and the exports `@vantageos/mosaic/server/config-view.html` and `@vantageos/mosaic/server/config-view` (`buildConfigViewResource` over `buildMcpAppResource` with an empty csp; `createConfigViewToolResult`; `CONFIG_VIEW_URI = "ui://mosaic/config-view"`). Route A for the legacy key (G5): the returned tool meta carries only the nested `_meta.ui.resourceUri`.
- Scripts: `check:config-view` (`scripts/check-config-view-bundle.mjs`: single file, no network primitive, gzip under 250,000 bytes; run in CI after the build) and `smoke:config-view` (real Chromium + minimal host, not in CI).
- i18n keys `ConfigView.*`, `ConfigList.*`, `ConfigDetail.*`, `DetailView.*` in `@vantageos/mosaic-i18n` locales and the inlined table (parity tested).
- Development-only: devDependencies `axe-core` 4.10.3 (jsdom WCAG test) and `@modelcontextprotocol/ext-apps` 2.0.4 (bundled into the single file, not a runtime dependency of the package).

---

## [0.6.0] — 2026-10-25 — zod 4 migration (security)

### Changed
- **BREAKING (security) — `zod` 3.25.28 -> 4.6.7** (GHSA-mrhx-c7xc-m3w5, fixed from 4.6.6). Released as **0.6.0** (0.x minor = breaking). Consumers that inherit mosaic's `zod` (for example `vantage-crm-extension`) leave the vulnerable 3.25.28 on the next bump.
  - Peer `@hookform/resolvers` `^3.10.0` -> `^5.1.0` (resolvers 3.x cannot read Zod 4 schemas) and peer `react-hook-form` `^7.54.0` -> `^7.55.0` (the minimum resolvers 5 declares). Both stay optional.
  - Exported schemas are Zod 4 schemas. `VirtualListPropsSchema`: `estimateSize`, `renderItem` and `onRowClick` are now "is a function" checks that pass the same function through (Zod 4 removed `z.function().args().returns()` as a props schema; the old form returned a validating wrapper that mosaic never used). `ZodError` messages are Zod 4 wording (for example `Too small: expected string to have >=1 characters`).
  - Internals: `z.record(v)` -> `z.record(z.string(), v)`; `required_error` -> `error`; every `import { z } from "zod"` -> `import * as z from "zod"`, because the named `z` export is not tree-shaken by esbuild (forms entry 99.7 kB gzipped against 34.2 kB, measured by `size-limit`).
  - Measured bundle cost of the migration (`size-limit`, with all dependencies): `dist/index.js` 149.3 kB -> 162 kB (limit 250), `dist/react/forms.js` and `dist/preact/forms.js` 21.2 kB -> 34.2 kB (limit 50).
- Development-only: pnpm overrides `uuid@<9` -> `^11.1.1` (GHSA-w5hq-g745-h8pq, reached through `nyc`, `jest-junit` and the Storybook test-runner only) and `@mcp-ui/client>zod` -> `^4.6.7` (`@mcp-ui/client` 7.1.1 declares `zod ^3.23.8`; mosaic never imports it, it is only an auto-installed optional peer). Overrides are workspace-local and do not ship in the package.

---

## [0.5.0] — 2026-10-11 — MCP App kit for ChatGPT and Claude (D0)

### Added
- **Behaviour change — declared secrets never reach `content[]`.** `createMosaicResource` (published `./server`) now strips every field declared in `MOSAIC_NEVER_SERIALISE` from the embedded props BY DEFAULT; pass `includeSecrets: true` to keep the previous behaviour. `createMosaicToolResult` carries a declared secret only in `_meta["mosaic/secrets"]` and throws `MosaicSecretLeakError` (naming the field, never the value) if one appears in `content[]`, or if a declared field does not exist on the view. A `TableView` column flagged `sensitive` is masked in markdown and stripped from the embedded props. `TokenDisplayOnceModal`'s fallback carries label, scope, expiry and an issuer-supplied fingerprint, never the token.
- **Behaviour notes for the #75 fallbacks.** `openLink` now hands the host the PARSED href, so `https://x.example` is sent as `https://x.example/` (trailing slash; a raw string with an embedded newline can no longer reach the host). The TransactionPreview markdown fallback joins the swap route with `→` instead of `>` (`USDC → WFUSE → FUSE`), because `>` is escaped as markdown. The secret guard in `createMosaicToolResult` compares case-folded and NFKC-normalised text on both sides.
- **Gate 4 script fail-closed** (`scripts/cross-runtime-subpath-coverage-check.py`): exit 2 naming the input for any unreadable input (package root, `package.json`, registry, built entry, empty category set, a registry that yields no categories or has no `components` list, or the PyYAML and built-in readers disagreeing) and exit 1 only for a real coverage gap; the default `--package-root` is the package the script lives in, not the working directory; the registry cross-check no longer skips without PyYAML (built-in reader) or with a missing registry (`--skip-registry-check` is the explicit opt-out).
- **MCP Apps views and host layer, delivery 2 (task k17ehg71z31ec50fkh95p3xxr58fjm98; Eta corrections k178bt8enj99wv1gtc8h3315kx8g0w13).**
  - **Views** (React + Preact barrels, FR+EN, Zod, Skeleton loading, `{}` parses as an empty state, A-1 markdown): `StatCard` (R08) and `BalanceCard` (R09, Fuse balance, exact decimal strings) in `display`; `MessageFeed` (R03, read-only, plain text, safe links) and `PipelineBoard` (R06, read-only, fullscreen board / inline summary, stage filter chips) in `display`; `Timeline` (R02) in `progress`; `TransactionPreview` (R11, prepare-only, swap-quote variant, **no sign / send / approve control**, "NOT SIGNED - preparation only") in `confirmation`.
  - **`TableView` extended** (R01 / R10, every new prop optional): sortable columns with `aria-sort`, `single` / `multiple` selection (`onSelectionChange` rows + keys), sticky header, compact density, column `align` / `width`, `amount` (exact decimal string compare) and `icon` cell kinds, `loading` Skeleton, serialisable `rows` in the schema.
  - **`RadioGroup` / `MultiSelect`** (R25): `appearance` `segmented` | `chips` (RadioGroup) and `chips` (MultiSelect: visible toggle buttons, `aria-pressed`, no dropdown).
  - **Host layer** (`./host`, `./react/host`, `./preact/host`): safe-area insets (H01), host style variables bridged onto mosaic-tokens + host fonts + transparent background (H02), `sendMessage` / `openLink` helpers that refuse what the host cannot honour (H04, H18), typed model-context blocks + `openai/modelContext` read + `selectionModelContext` (H03), hooks `useMosaicHostLayout`, `useSendMessage`, `useOpenLink`.
  - **Server**: `buildMcpAppResource({ visibility, hostFonts })` (H05); `createMosaicToolResult` returning `content: [text, ui:// resource]` (A-1) and a `<name>ToMarkdown` for all 12 components (H17). `createMosaicResource` now supports 12 components, honours its `uri` and `markdownFallback` options, and `_meta.ui.fallback` (kept: published contract) carries the data instead of a title and note.
  - **Adapter**: `startSizeReporting` / `postSizeChanged` send `ui/notifications/size-changed` from the raw adapter (H15).
- **Fix — host-context dispatcher** (Eta #74 re-gate): a foreign handler that overwrites `app.onhostcontextchanged` while subscribers are live is adopted as `previous` and the dispatcher reinstalled on the next subscribe; resubscribe-after-full-unsubscribe is pinned by a test that goes RED when `dispatchers.delete(app)` is removed.
- **MCP Apps host layer for ChatGPT and Claude (task k17ehg71z31ec50fkh95p3xxr58fjm98, items 1-2).** New subpaths `./host` (framework-agnostic core: host theme/display mode/locale/container dimensions, `openai/deepLink` when present, `requestDisplayMode` limited to inline | fullscreen with a typed AND runtime refusal of `pip` for a ChatGPT host, `updateModelContext` over `ui/update-model-context`, host theme mapped onto mosaic-tokens `data-theme`), `./react/host` and `./preact/host` (hooks over the core) and `./server/resource` (`buildMcpAppResource`: pure, no React/DOM; `_meta.ui` standard keys first with the four csp arrays explicit, `domain` derived from `servedUrl` for Claude, `openai/*` keys only when passed: `_meta["openai/ui"]` display modes on the resource, `openai/outputTemplate` and `openai/ui` entrypoints on the tool; deepLink typed as `{ url }`; ChatGPT detected from `openai/*` keys, no user-agent sniffing). Composes with ext-apps `registerAppResource`/`registerAppTool`, which pass `_meta` through. No new dependency: the ext-apps `App` is typed structurally.
- **Fix — `react/media` and `preact/media` were empty barrels; Gate 4 passed anyway.** Both now re-export `StatusBadge` (+ props type, schema, validator) from the existing `display` components (display exports kept, no new component), and Gate 4 now fails any runtime subpath entry whose built `.js` or `.d.ts` exports zero symbols, naming the entry (`exports-zero-symbols`).

---

## [0.4.0] — 2026-10-04

### Added
- **Badge primitive, cross-runtime.** `Badge` is exported from `./display`, `./react/display` and
  `./preact/display`, with its schema, stories, i18n strings and a 205-line React test. Landed on
  `main` in #61 against `target 0.3.2` and unpublished until this release, so no consumer could
  import it.
- **`docs/GA-RELEASE-V0.3.1.md`** — the canonical release procedure (bilingual EN+FR): the five
  fail-closed CI gate jobs, the `ETA_APPROVED_TASK_ID` approval hook, the
  `prepublishOnly`/`postpublish` workspace-rewrite pattern, the 0.3.0 → 0.3.1 incident and its
  lesson, the cross-runtime architecture and the migration guide. Written for 0.3.1 and itself
  unpublished until now, which is why this release follows it rather than a recalled procedure.

### Documentation
- **The package README was frozen at 0.3.1 and is rewritten against the built artifact.**
  It told a consumer to `npm install @vantageos/mosaic@^0.2.0 @vantageos/mosaic-tokens@^0.2.0`,
  neither of which is what ships. Corrected to the versions actually published.
- **Six sentences claiming form primitives were still unshipped are deleted.** Each had
  been appended as a primitive landed and never removed, so each sat directly above a
  table row documenting the very primitive it called missing. All of Input, Textarea,
  Select, Checkbox, MultiSelect, RadioGroup and FieldArray are exported — read from
  `dist/react/forms.d.ts`, not from the prose.
- **A derived per-subpath export inventory replaces a partial list that read as complete.**
  It records that `media` exports no components although it is one of the seven categories
  gated for cross-runtime parity.
- **Bundle sizes are the `size-limit` output with their gates**, replacing figures for
  surfaces the gate no longer measures.
- **The changelog link pointed at the repo root**, which is not the file the tarball
  carries; it now points at this one.
- **The README stated MIT while `package.json` carried no `license` field** and `files`
  shipped no LICENSE, so every version up to 0.3.1 reached consumers with no licence terms
  at all.

### Added — licence
- **`FSL-1.1-Apache-2.0` is now declared and shipped.** `package.json` carries the
  `license` field, `LICENSE` is in `files`, and the file is byte-identical to the one every
  sibling `@vantageos` package ships
  (sha256 `3d458972e6e84e5d2361a886ef64b07aefdc38dd8955e281ea8c2ae8849646a4`). Verified
  against what the registry serves for `mosaic-blocks`, `mosaic-tokens` and `mcp-doctor` —
  this package was the only one of the four publishing `license: NONE`. Nothing about the
  terms is new; they were simply never attached to this package.

### Changed
- **`@vantageos/mosaic-tokens` moves from `^0.2.0` to `^0.7.0`** in the published manifest. This is
  why the release is `0.4.0` and not the `0.3.2` the source commit targeted: `^0.2.0` does **not**
  satisfy `0.7.0` (a caret on a `0.x` range pins the minor), so a consumer upgrading receives a
  five-minor jump in a runtime dependency. On a `0.x` package the minor is the only available
  signal for that, and a patch number would have understated it.

  The range was never edited by hand — the manifest carries `workspace:*` and `prepublishOnly`
  resolves it to whatever the sibling package is at, which is now `0.7.0`. That is correct
  behaviour and it is precisely why the published version has to be derived from the packed
  tarball rather than from the commit that said `target 0.3.2`.

### Note on this release
Nothing else changed in the source. `latest` served `0.3.1` from 2026-06-13 until this version, so
the items above are the entire delta a consumer receives — derived by locating the commit that set
the version to `0.3.1` and listing what touched `packages/mosaic` after it, not by reading a date
window (a date window includes the release commits themselves and reported 19).

---

## [0.3.1] — 2026-06-13 — hotfix: workspace:* leak in published 0.3.0 manifest (Path B — root-cause fix)

### Fixed
- **External npm install of `@vantageos/mosaic@0.3.0` was broken**: the published manifest carried `"@vantageos/mosaic-tokens": "workspace:*"` as a runtime dependency. The `workspace:*` protocol is a bun/pnpm/yarn monorepo specifier that the npm registry cannot resolve to a real version, so any external `npm install @vantageos/mosaic` failed with `ETARGET No matching version found for @vantageos/mosaic-tokens@workspace:*`. Gamma flag via Pi msg `jn77k1v2414far8z5b7abxgjqn88jq9b`. Task `k1769bhq5f7z56yyfs143jsw5588k7j6` (mission `k57b6d1bzc318pc4gqmhe4tapx88jqbd`).

### Path B — root-cause fix (Gamma defect-owner recommendation, msg `jn7fjf62mnzrwfhe2p9vfwymxn88ks67`)

The first iteration of this PR rewrote `packages/mosaic/package.json` source from `workspace:*` → `^0.2.0`, but this approach:
- broke CI (`ERR_PNPM_OUTDATED_LOCKFILE` — pnpm frozen-lockfile no longer matched the manifest), AND
- severed the monorepo workspace link (sibling `mosaic-tokens` would resolve from npm, not the local package), AND
- re-leaks on every future release unless the spec is permanently pinned (which breaks dev linking).

Path B keeps the source `workspace:*` reference (lockfile stays valid → CI green) and **rewrites at publish-time only**:

- **NEW** `packages/mosaic/scripts/rewrite-workspace-deps.mjs` — Node stdlib-only script. Walks `dependencies` / `peerDependencies` / `devDependencies` / `optionalDependencies`; for every `workspace:*` (or `workspace:^` / `workspace:~`) ref, reads the sibling package's `package.json` `version` field from `packages/<bare-name>/package.json` and rewrites the spec to `^<version>`. Mutates `packages/mosaic/package.json` in place for the duration of the publish step.
- **MODIFIED** `prepublishOnly` script now runs the rewrite FIRST: `node scripts/rewrite-workspace-deps.mjs && pnpm run build && pnpm run test && pnpm run size-limit && node scripts/check-eta-gate.js`.
- **NEW** `postpublish` script reverts the mutation via `git checkout HEAD -- package.json`, leaving the source repo in its workspace-linked state for monorepo dev.

This preserves monorepo dev (`workspace:*` resolves to the local sibling) AND ships a registry-resolvable manifest (`^<version>` in the published tarball). The rewrite happens during `npm publish` (which invokes `prepublishOnly` automatically), and the postpublish revert ensures no source drift.

### Verify post-publish
- `npm view @vantageos/mosaic@0.3.1 dependencies` — `@vantageos/mosaic-tokens` shows `^0.2.0`, no `workspace:*` anywhere.
- Clean install: `mkdir /tmp/smoke && cd /tmp/smoke && npm init -y && npm install @vantageos/mosaic@0.3.1` — exits 0, pulls `@vantageos/mosaic-tokens@0.2.0` from registry.
- `git diff HEAD -- packages/mosaic/package.json` post-publish — clean (postpublish reverted).

### F-list track
- Tracked in F-list `k173e0bwvfpmngwrrtcqh3zzj988fnaq` priority MAX. The rewrite script is fleet-wide reusable for any other `@vantageos/*` monorepo package that publishes via `npm publish` (vs `pnpm publish` which auto-rewrites).

---

## [0.3.0] — GA — 2026-06-13

### Added
- All Wave 1 + Wave 2 components promoted from `0.3.0-alpha.1` with no breaking API changes.
- `forms` category becomes stable (7th top-level taxonomy bucket).
- **D-PR1 — Pre-publish dry-run evidence for v0.3.0 GA.** New doc `docs/D-PR1-PRE-PUBLISH-DRY-RUN-V0.3.0.md` (bilingual EN+FR) capturing the hard-evidence pre-publish gate run in a fresh sandbox worktree off `origin/main` @ `7ae5450`: sandbox build-pass (RULE #19, `SANDBOX_BUILD_PASS_ID=7ae5450`, build exit 0), Gate 1 build-parity (exit 0), `npm pack --dry-run` (150 files / 511.8 kB / unpacked 3.0 MB / version 0.3.0 / sha `31caed2f`, CHANGELOG + README + package.json + registry.yaml + full `dist/` surface present — **no real publish**), corrected vendored cross-runtime subpath coverage gate (`--ga-mode`, exit 0, 0 missing), and the full gate set re-run green (tsc, biome, vitest 854, playwright-axe 29, size-limit, registry-drift, storybook-test 103, Gate 2 peer-resolution, Gate 3 coherence 10). Documents the **D-T1 blocker**: the canonical B-PR1 skill / B-PR2 publish hook carry a category-prefixed layout defect (`./forms/react`) vs Mosaic's runtime-prefixed layout (`./react/forms`) and **false-block** the real publish — must be fixed before `tag v0.3.0` (Sigma task `k176e5rpz`); plus `ETA_APPROVED_TASK_ID` must be set after Eta approval. Mission `k57b6d1b` · task `k177e1wr`. No source/build/gate code changed — docs-only.
- **CI Gate 4 — Cross-runtime subpath coverage (B-PR3).** New fail-fast CI gate asserting that **every bare component category** in `packages/mosaic/package.json` `exports` (`./forms`, `./progress`, `./display`, `./artifacts`, `./confirmation`, `./media`, `./input`) also exports a **non-empty** `dist` artifact under **both** `./react/<cat>` and `./preact/<cat>`. This is the gate that would have caught the original v0.3.0 GA blocker (foundation components present as bare exports but missing/empty under `/react` + `/preact`).
  - New vendored script `packages/mosaic/scripts/cross-runtime-subpath-coverage-check.py` — vendored from the canonical B-PR1 skill `mosaic-cross-runtime-subpath-coverage-check` (VantageRegistry; PR #20). Stdlib-only, with an optional PyYAML registry cross-check that degrades gracefully when PyYAML is absent (no Python dependency added to CI). Carries one documented deviation: a `RUNTIME_PREFIXED` toggle adapting the canonical category-prefixed layout (`./forms/react`) to this repo's runtime-prefixed layout (`./react/forms`).
  - New job `cross-runtime-subpath-coverage` (`needs: build-parity-cross-runtime`) builds tokens + mosaic so `dist/` exists, then runs `python3 .../cross-runtime-subpath-coverage-check.py --package-root packages/mosaic --ga-mode` (exit 1 fails CI with a `component × runtime` diagnostic). CI-side equivalent of the B-PR2 npm-publish hook.
  - New doc `docs/CROSS-RUNTIME-GATE.md` (bilingual EN+FR). Additive change — no existing gate (Gate 1 build-parity, Gate 2 peerDeps smoke, Gate 3 coherence, `ci` job) weakened or replaced. Mission `k57b6d1b` · task `k176pzsszyy4v3f505khwg33gx88j36n`.

### Fixed
- CI Gate 2 (PeerDeps optionality smoke) now runs GREEN (unblocks v0.3.0 GA publish gate). Two layered bugs, both packaging-scope:
  - **Build (tsup):** the preact runtime bundles that re-export the shared React implementation (`preact/progress`, `preact/input`, `preact/confirmation`, `preact/forms`) shipped `import … from "react/jsx-runtime"` and `import … from "react"`. `esbuildOptions.alias` (`react → preact/compat`) never fired because tsup auto-externalises peerDeps (`react`, `react/jsx-runtime`) *before* alias resolution, so the alias was a no-op for those specifiers. A react-only consumer (which has react) could therefore resolve `@vantageos/mosaic/preact/*` even with preact absent — optionality broken in both directions. Fix: replaced the alias with an esbuild `onResolve` plugin (`mosaic-react-to-preact`) that deterministically rewrites the whole react family (`react`, `react-dom`, `react-dom/client`, `react/jsx-runtime`, `react/jsx-dev-runtime`) to their preact equivalents and marks them external; paired with `noExternal: [/^react…/]` on the preact pass so tsup's own external plugin returns undefined for the react family and lets the rewrite run. Added `preact/jsx-runtime` to `PREACT_EXTERNAL`. Preact bundles now import only preact specifiers; react bundles unchanged.
  - **Smoke fixture (run-smoke.sh):** the fixtures installed mosaic via `npm install file:../../../packages/mosaic`, which npm symlinks into the monorepo source tree; Node then resolved the bundle's runtime imports by climbing out of the fixture into the monorepo root `node_modules` (where both react and preact are hoisted devDeps), producing a false PASS. Rewrote the driver to model a real npm consumer faithfully: `pnpm pack` both packages (rewriting the `workspace:*` tokens dep to a concrete version) and install the tarballs into an isolated `mktemp -d` consumer outside the repo tree, with `--legacy-peer-deps` so npm does not auto-install the *transitive* peer react pulled by `@tanstack/react-virtual` into a preact-only consumer. Fixture assertions (`index.mjs`) untouched. Smoke now PASSES: react-only resolves `react/*` and fails `preact/*`; preact-only resolves `preact/*` and fails `react/*`.
- CI `biome check --error-on-warnings` now exits 0 on `main` (unblocks v0.3.0 GA publish gate): suppressed 6 `noNonNullAssertion` lint errors in VirtualList tests (React + Preact) with justified `biome-ignore` comments matching repo convention, plus format/organizeImports auto-fixes across 7 files.
- `forms/Select.tsx` (React + Preact) biome a11y gate: replaced the blanket `biome.json` per-file rule override with scoped, justified `biome-ignore` comments on exactly the 6 flagged ARIA roles per runtime (`useSemanticElements` on the `combobox`/`listbox`/`option` roles, `noNoninteractiveElementToInteractiveRole` on `ul`→`listbox` + `li`→`option`, `useFocusableInteractive` on the `li`). These are biome heuristic false-positives on the WAI-ARIA APG combobox + listbox pattern (options managed via `aria-activedescendant`, intentionally not in the tab order). Comments mirror the existing `noAutofocus` APG-pattern suppression; no JSX/logic changed. Added `tests/a11y/Select.spec.ts` (axe-core) proving 0 violations on the pattern.
- CI `playwright-axe` step now runs GREEN (unblocks v0.3.0 GA `npm-publish` gate, which is `needs: ci`). Root cause from real CI logs: the runner ships no browsers, so every a11y spec died at `browserType.launch` ("Executable doesn't exist"). Fixes: (1) added a `playwright install --with-deps chromium` step before `playwright-axe` in `.github/workflows/ci.yml`; (2) normalized the stale `/storybook/?story=` spec URLs (StatusBadge, MarkdownRenderer, ConfirmDialog, TokenDisplayOnceModal, ProgressBar) to the working `/iframe.html?id=` convention used by `Select.spec.ts`, corrected three wrong story-id slugs (`media-statusbadge--error-state`, `artifacts-markdownrenderer--error-state`, `progress-progressbar--default`), and scoped axe to `#storybook-root` so the Storybook iframe shell's page-level best-practice rules no longer mask component results; (3) `TableView.spec.ts` now waits via `getByRole("table")` (matches the native `<table>` implicit role; the CSS `[role="table"]` selector never matched) and scopes axe to `#storybook-root`.
- `display/TableView.tsx`: fixed a real axe violation (`scrollable-region-focusable`, WCAG 2.1.1 / 2.1.3, serious) — the virtualized scroll viewport is scrollable but was not keyboard-operable. Added `tabIndex={0}` + `role="region"` + `aria-label` (justified `biome-ignore` comments matching repo convention). Full `tests/a11y/` suite now passes 29/29 with axe 0 violations under `CI=true` against the Playwright `webServer`.

---

## [0.3.0-alpha.1] — 2026-06-11

### Added
- **`RadioGroup`** (Wave 2 T17) — WCAG-AA mutually exclusive single-choice form primitive. Cross-runtime: `@vantageos/mosaic/react/forms` + `@vantageos/mosaic/preact/forms`. Roving tabindex (WAI-ARIA §3.10), Arrow/Home/End keyboard navigation, `aria-orientation`, group-level and per-option disabled.
- **`Select`** (Wave 2 T13) — single-select dropdown implementing the ARIA combobox+listbox pattern (APG 2024). Optional in-popup search. ArrowUp/Down/Home/End/Enter/Escape/type-ahead keyboard navigation. Shared pure logic (`Select.logic.ts`) referenced by both runtimes.
- **`MultiSelect`** (Wave 2 T15) — multi-value dropdown with removable chips. `aria-multiselectable`, per-chip `aria-label="Remove {label}"`, `maxItems` gate, searchable filter, Backspace removes last chip.
- **`Textarea`** (Wave 2 T12) — multi-line text input with optional `autoResize` (grow-to-fit) and `maxLength` clamping enforced at the `onChange` boundary before RHF receives the value.
- **`Input`** (Wave 2 T11) — first field primitive of the `forms` category. Five HTML input types (`text | email | password | number | url`). `aria-invalid` + `aria-describedby` wired automatically.
- **`Checkbox`** (Wave 2 T14) — boolean checkbox with `indeterminate` state (DOM `.indeterminate = true` + `aria-checked="mixed"`), optional `description` wired to `aria-describedby`.
- **`FieldArray`** (Wave 2 T16) — render-prop wrapper around RHF `useFieldArray`. Keys rows by stable `field.id` (not array index). Provides `append / remove / move / swap / insert / prepend / replace / update`. WCAG-AA `role="list"` + `role="listitem"` container.
- **`ConfirmModal`** alias (Wave 1 T9-v2) — thin re-export of `ConfirmDialog` on `@vantageos/mosaic/react/confirmation` and `@vantageos/mosaic/preact/confirmation`. Referential identity invariant (`ConfirmModal === ConfirmDialog`) enforced by tests.
- **`VirtualList<T>`** (Wave 1 T2) — generic virtualized list using `@tanstack/react-virtual` v3. API: `items`, `itemHeight`, `estimateSize`, `renderItem`, `onRowClick`, `overscan`, `className`, `locale`. WCAG-AA when `onRowClick` present (`role="button"`, `tabIndex={0}`, Enter/Space handlers). Bilingual empty state (EN/FR).
- **`forms` category** (Wave 2 T10 scaffold) — 7th top-level taxonomy bucket. Five scaffold primitives: `useMosaicForm`, `FormProvider`, `FormField`, `ErrorDisplay`, `SubmitButton`. Default validation mode `"onBlur"`. Subpaths: `@vantageos/mosaic/react/forms`, `@vantageos/mosaic/preact/forms`, `@vantageos/mosaic/forms` (back-compat root).
- `react-hook-form ^7.54.0` and `@hookform/resolvers ^3.10.0` added as optional peer dependencies.
- `./forms`, `./react/forms`, `./preact/forms` subpath exports added.

### Fixed
- Cascade-merge build break (hotfix 2026-06-11): restored JSDoc openers, deduped barrel re-exports, dropped phantom `Badge` refs, added missing `Skeleton` i18n strings.

### Wave 1 additions (also shipping in 0.3.0-alpha.1 codebase)
- **`Tabs`** (T5) — cross-runtime React 19 + Preact 10, WCAG-AA.
- **`Alert`** (T8) — persistent inline banner (React 19 + Preact 10).
- **`Toast`** (T3) — ephemeral notification (confirmation category, Chi+Hermes convergence).
- **`Skeleton`** (T6) — loading placeholder (React 19 + Preact 10).
- **`EmptyState`** (T7) — empty list / zero-data state (display category, Hermes+Chi convergence).
- Three new CI gate jobs wired into `ci.yml` per Standard v1.2 §20.

---

## [0.2.2] — 2026-06-11

### Fixed
- **Critical — §18.5 type surface contract**: `tsup.config.ts` react pass changed from `clean: true` to `clean: false`. The three sibling tsup configs (react / preact / tokens re-export) ran their DTS phases in parallel; the react DTS pass finished last and previously wiped `dist/preact/*.d.ts` and `dist/tokens.d.ts` written by the sibling passes. All DTS files now persist on disk.
- Added `prebuild` script (`node -e "fs.rmSync('dist',{recursive:true,force:true})"`) to guarantee a clean `dist` before tsup runs, replacing the racy in-pass `clean: true`.

---

## [0.2.1] — 2026-06-11 (YANKED — superseded by 0.2.2)

### Added
- `TableView.onRowClick(row, index)` and `StreamingTableView.onRowClick` — when provided, rows render with `role="button"`, `tabIndex={0}`, and Enter/Space keyboard handlers. Fixes 5-BU ABSOLUTE blocker (Phi + Chi + Theta + Hermes + Demeter).

### Notes
- 100% back-compat with v0.2.0: when `onRowClick` is undefined, row rendering is byte-identical to v0.2.0.

---

## [0.2.0] — 2026-06-02

### Added
- **Cross-runtime subpaths** — `@vantageos/mosaic/react/<cat>` (React 19) and `@vantageos/mosaic/preact/<cat>` (Preact 10) for all 6 categories (`progress`, `input`, `display`, `artifacts`, `confirmation`, `media`). Path A architecture (single package, multi-runtime subpaths) replaces forked maintenance.
- **`@vantageos/mosaic/tokens` subpath** — convenience re-export of `@vantageos/mosaic-tokens`.
- **tsup three sibling configs** — react pass (legacy v0.1.2 entries + new `react/<cat>`), preact pass (`preact/<cat>` ESM-only with esbuild `alias` mapping `react` → `preact/compat`), tokens re-export shim.
- **`preact ^10.25.0`** added to peerDependencies. All peer deps (`react`, `react-dom`, `preact`, `react-i18next`, `@mcp-ui/client`, `rxjs`) marked optional via `peerDependenciesMeta`.
- **`@vantageos/mosaic-tokens`** (new sibling package) — 58 framework-free design tokens across 6 categories: 15 colors (OKLCH × 3 shades × 5 statuses), 8 spacing values, 14 typography vars, 6 shadows, 7 radii, 8 motion. Three surfaces: CSS custom properties, typed JS exports, Tailwind v4 plugin.

### Changed
- Standard §18 "Cross-Runtime Support (v0.2.0 amendment)" published to `mosaic-architecture-standard-v1.md` documenting the A1 architecture, exports surface table, peerDependenciesMeta model, bundle targets, new CI gates, compatibility commitments, and per-BU migration guide.

---

## [0.1.2] — 2026-06-02

### Added
- Per-component subpath exports: `@vantageos/mosaic/progress`, `/input`, `/display`, `/artifacts`, `/confirmation`, `/media`, `/server`.
- `TableView` static rows array overload — accepts `rows: Row[]` for already-fetched data. Streaming variant renamed to `StreamingTableView` with `rows$: Observable`.

### Fixed
- Removed `recharts` from dependencies (unused in v0.1.0 — will re-add as optional peer when Chart component lands).
- Moved `rxjs` from dependencies → optional peerDependencies.

### Migration from 0.1.1
- Root imports (`import { Foo } from '@vantageos/mosaic'`) still work — root export preserved.
- For optimal tree-shaking, switch to subpath: `import { ProgressBar } from '@vantageos/mosaic/progress'`.
- Streaming usage: rename `<TableView rows$={obs}>` to `<StreamingTableView rows$={obs}>` and ensure `rxjs` is in your project deps.

---

## [0.1.1] — 2026-06-02

### Added
- `no-hardcode-strings.test.ts` — vitest AST scan enforcing zero raw JSX text children with alphabetic content (Eta axis 6 CONDITION fix path).
- Whitelist mechanisms: same-line `// allow-hardcode-i18n: <reason>` comment and file-level `// allow-hardcode-i18n-file: <reason>` comment.
- Auto-exempt: `.test.tsx`, `.spec.tsx`, `.stories.tsx` files.

---

## [0.1.0] — 2026-05-28

### Added
- Initial release — 6 consumer-driven MCP UI components: `MarkdownRenderer`, `TokenDisplayOnceModal`, `TableView`, `ConfirmDialog`, `StatusBadge`, `ProgressBar`.
- Monorepo scaffold: pnpm + turbo + 4 pattern infrastructure + CI gate.
- Zod runtime validation on all component props.
- `registry.yaml` with component catalogue.
- i18n consumer-driven model (zero hardcoded JSX text).

---

[Unreleased]: https://github.com/elpiarthera/vantageos-mosaic/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/elpiarthera/vantageos-mosaic/compare/v0.2.2...v0.3.0
[0.3.0-alpha.1]: https://github.com/elpiarthera/vantageos-mosaic/compare/v0.2.2...v0.3.0-alpha.1
[0.2.2]: https://github.com/elpiarthera/vantageos-mosaic/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/elpiarthera/vantageos-mosaic/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/elpiarthera/vantageos-mosaic/compare/v0.1.2...v0.2.0
[0.1.2]: https://github.com/elpiarthera/vantageos-mosaic/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/elpiarthera/vantageos-mosaic/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/elpiarthera/vantageos-mosaic/releases/tag/v0.1.0
