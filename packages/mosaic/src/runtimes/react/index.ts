/**
 * @vantageos/mosaic/react — top-level React 19 runtime barrel.
 *
 * Re-exports every runtime category barrel that loads no optional peer beyond react and react-dom,
 * plus the host hooks, so a consumer with the README's React install line (react + react-dom)
 * imports it without anything else.
 *
 * Kept on their own subpaths, NOT re-exported here, because each statically imports an optional
 * peer and would make this entry throw ERR_MODULE_NOT_FOUND for a consumer without it:
 *   - ./react/forms   needs react-hook-form + @hookform/resolvers
 *   - ./react/chart   needs echarts
 *   - ./react/diagram needs mermaid
 * (The root entry `@vantageos/mosaic` leaves forms out for the same reason.)
 */
export * from "./components/progress/index.js";
export * from "./components/input/index.js";
export * from "./components/display/index.js";
export * from "./components/artifacts/index.js";
export * from "./components/confirmation/index.js";
export * from "./components/media/index.js";
export * from "./host/index.js";
