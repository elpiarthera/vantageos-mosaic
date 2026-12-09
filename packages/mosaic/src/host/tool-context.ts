/**
 * Tool-call context — framework-neutral core of `useToolContext`.
 *
 * A view rendered for a tool call learns where that call stands from four host notifications
 * (MCP Apps spec 2026-01-26; ext-apps 2.0.4 `App`, `AppEventMap` in `dist/src/app.d.ts`):
 *
 * | SDK event          | `on*` slot            | params                         | effect                  |
 * |--------------------|-----------------------|--------------------------------|-------------------------|
 * | `toolinputpartial` | `ontoolinputpartial`  | `{ arguments? }` (healed JSON) | pending, `partialInput` |
 * | `toolinput`        | `ontoolinput`         | `{ arguments? }`               | pending, `input`        |
 * | `toolresult`       | `ontoolresult`        | `CallToolResult`               | ready, or error on `isError` |
 * | `toolcancelled`    | `ontoolcancelled`     | `{ reason? }`                  | cancelled               |
 *
 * Registration happens SYNCHRONOUSLY when the store is created, so a store created before
 * `connect()` misses no notification. It never clobbers a handler someone else set: on an app
 * with `addEventListener` (the real ext-apps `App`) the store adds listeners and leaves the `on*`
 * slots alone; on an app with the `on*` slots only, it wraps the handler already there and calls
 * it first. On such an app a handler ASSIGNED after the store replaces the store's (DOM replace
 * semantics): create the store last, or give the app `addEventListener`.
 *
 * The App is typed STRUCTURALLY, like the rest of the host layer: no runtime import of ext-apps.
 */

export type ToolCallStatus = "pending" | "ready" | "error" | "cancelled";

/** The standard MCP `CallToolResult`, structurally. */
export interface ToolResultLike {
  content?: Array<{ type: string; [key: string]: unknown }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
  _meta?: Record<string, unknown>;
  [key: string]: unknown;
}

/**
 * Why the call is not ready. `tool-error`: the result carried `isError`, `message` is its first
 * text block. `cancelled`: the host cancelled the call, `message` is its reason. Both are raw
 * host/server text: show a localized message to the person, never this one.
 */
export interface ToolCallError {
  kind: "tool-error" | "cancelled";
  message: string | undefined;
}

export interface ToolContextSnapshot<
  TInput extends Record<string, unknown> = Record<string, unknown>,
  TResult extends ToolResultLike = ToolResultLike,
> {
  status: ToolCallStatus;
  /** The last partial arguments received in this cycle (incomplete, may change). */
  partialInput: Partial<TInput> | undefined;
  /** The complete arguments of this cycle. */
  input: TInput | undefined;
  /** The tool result of this cycle, an `isError` one included. */
  result: TResult | undefined;
  /** Set when `status` is `error` or `cancelled`. */
  error: ToolCallError | undefined;
}

export type ToolEventName = "toolinputpartial" | "toolinput" | "toolresult" | "toolcancelled";

/**
 * A listener as the app types it. Method-declared so its parameter is compared bivariantly: the
 * ext-apps `App.addEventListener<K>` hands each event its own params type, the store takes
 * `unknown` and narrows.
 */
export type ToolEventListener = { bivariant(params: unknown): void }["bivariant"];

/** The slice of the ext-apps `App` the store reads. */
export interface ToolContextAppLike {
  ontoolinput?: unknown;
  ontoolinputpartial?: unknown;
  ontoolresult?: unknown;
  ontoolcancelled?: unknown;
  /** ext-apps `App.addEventListener` (multi-listener, never replaces the `on*` handler). */
  addEventListener?(event: ToolEventName, handler: ToolEventListener): void;
}

export interface ToolContextStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): ToolContextSnapshot;
}

const INITIAL: ToolContextSnapshot = Object.freeze({
  status: "pending",
  partialInput: undefined,
  input: undefined,
  result: undefined,
  error: undefined,
});

type Args = { arguments?: Record<string, unknown> } | undefined;

function firstText(result: ToolResultLike): string | undefined {
  const block = result.content?.find((b) => b.type === "text" && typeof b.text === "string");
  return block?.text as string | undefined;
}

const terminal = (s: ToolContextSnapshot) => s.status !== "pending";

/**
 * Transitions. A partial input after a terminal state, or a complete input after a terminal state
 * whose cycle already had one, starts a new pending cycle. A complete input reaching a terminal
 * cycle that never had one is the late input of that same call (hosts may send it after the
 * result): it is attached and the status stays.
 */
export function reduceToolContext(
  s: ToolContextSnapshot,
  event: ToolEventName,
  params: unknown,
): ToolContextSnapshot {
  switch (event) {
    case "toolinputpartial": {
      const partialInput = (params as Args)?.arguments;
      return terminal(s) ? { ...INITIAL, partialInput } : { ...s, partialInput };
    }
    case "toolinput": {
      const input = (params as Args)?.arguments;
      if (!terminal(s)) return { ...s, input };
      return s.input === undefined ? { ...s, input } : { ...INITIAL, input };
    }
    case "toolresult": {
      const result = (params ?? {}) as ToolResultLike;
      return result.isError === true
        ? {
            ...s,
            status: "error",
            result,
            error: { kind: "tool-error", message: firstText(result) },
          }
        : { ...s, status: "ready", result, error: undefined };
    }
    case "toolcancelled": {
      const reason = (params as { reason?: unknown } | undefined)?.reason;
      return {
        ...s,
        status: "cancelled",
        error: { kind: "cancelled", message: typeof reason === "string" ? reason : undefined },
      };
    }
  }
}

const EVENTS: readonly ToolEventName[] = [
  "toolinputpartial",
  "toolinput",
  "toolresult",
  "toolcancelled",
];

function attach(app: ToolContextAppLike, event: ToolEventName, fn: (params: unknown) => void) {
  if (typeof app.addEventListener === "function") {
    app.addEventListener(event, fn);
    return;
  }
  const slot = `on${event}` as const;
  const previous = app[slot];
  app[slot] = (params: unknown) => {
    if (typeof previous === "function") previous(params);
    fn(params);
  };
}

/** A new store on `app`; registers its handlers now (call it before `connect()`). */
export function createToolContextStore(app: ToolContextAppLike): ToolContextStore {
  let state = INITIAL;
  const listeners = new Set<() => void>();
  for (const event of EVENTS) {
    attach(app, event, (params) => {
      state = reduceToolContext(state, event, params);
      for (const l of [...listeners]) l();
    });
  }
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => state,
  };
}

const stores = new WeakMap<ToolContextAppLike, ToolContextStore>();

/**
 * The one store of `app`, created (and registered) on first use. Call it at app creation, before
 * `connect()`, so the notifications that arrive before the first render are kept; `useToolContext`
 * reads the same store.
 */
export function getToolContextStore(app: ToolContextAppLike): ToolContextStore {
  let store = stores.get(app);
  if (!store) {
    store = createToolContextStore(app);
    stores.set(app, store);
  }
  return store;
}

/** A store that never changes: what the hooks read when no app is connected yet. */
export const ABSENT_TOOL_CONTEXT_STORE: ToolContextStore = Object.freeze({
  subscribe: () => () => {},
  getSnapshot: () => INITIAL,
});
