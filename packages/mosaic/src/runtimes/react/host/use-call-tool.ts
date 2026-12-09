/**
 * `useCallTool` bound to React's hooks. The implementation is the single one in
 * `host/call-tool.ts`; the preact pass rewrites `react` to `preact/compat`, so a shared view
 * importing this module gets the same hook under Preact.
 */
import { useEffect, useRef, useState } from "react";
import { createUseCallTool } from "../../../host/call-tool.js";

/**
 * Calls a server tool from the view (action buttons, refresh) with `data`, `error` (a typed
 * `ToolError`) and `isPending`. Pass the ext-apps `App` (or anything with `callServerTool`);
 * type the calls with a tool map: `useCallTool<MyTools>(app)`.
 */
export const useCallTool = createUseCallTool({ useState, useRef, useEffect });
