/**
 * `useCallTool` bound to Preact's hooks. The implementation is the single one in
 * `host/call-tool.ts`.
 */
import { useEffect, useRef, useState } from "preact/hooks";
import { createUseCallTool } from "../../../host/call-tool.js";

/**
 * Calls a server tool from the view (action buttons, refresh) with `data`, `error` (a typed
 * `ToolError`) and `isPending`. Pass the ext-apps `App` (or anything with `callServerTool`);
 * type the calls with a tool map: `useCallTool<MyTools>(app)`.
 */
export const useCallTool = createUseCallTool({ useState, useRef, useEffect });
