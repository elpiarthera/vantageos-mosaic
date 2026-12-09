/**
 * @vantageos/mosaic/preact — top-level Preact 10 runtime barrel.
 *
 * Re-exports every runtime category barrel that loads no optional peer beyond preact, plus the
 * host hooks, so a consumer with the README's Preact install line (preact) imports it without
 * anything else.
 *
 * Kept on their own subpaths, NOT re-exported here, because each statically imports an optional
 * peer and would make this entry throw ERR_MODULE_NOT_FOUND for a consumer without it:
 *   - ./preact/forms   needs react-hook-form + @hookform/resolvers
 *   - ./preact/chart   needs echarts
 *   - ./preact/diagram needs mermaid
 */
export * from "./components/progress/index.js";
export * from "./components/input/index.js";
export * from "./components/display/index.js";
export * from "./components/artifacts/index.js";
export * from "./components/confirmation/index.js";
export * from "./components/media/index.js";
export * from "./host/index.js";
