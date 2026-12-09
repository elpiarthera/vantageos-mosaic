/**
 * `useViewTool` bound to React's hooks. The implementation and the registry are the single ones in
 * `host/view-tools.ts`; the preact pass rewrites `react` to `preact/compat`.
 */
import { useEffect, useRef } from "react";
import { createUseViewTool } from "../../../host/view-tools.js";

/**
 * Registers a tool the assistant can call while this component is mounted: listed to the host
 * with the JSON schema of its Zod `inputSchema`, called with the validated, typed input, removed
 * on unmount (the host is told the list changed). Pass the ext-apps `App`, created with
 * `{ tools: { listChanged: true } }`.
 */
export const useViewTool = createUseViewTool({ useRef, useEffect });
