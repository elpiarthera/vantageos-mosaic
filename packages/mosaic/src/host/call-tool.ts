/**
 * View → server tool calls (`callServerTool`), framework-neutral.
 *
 * Bridge: anything with ext-apps' `App.callServerTool`. The real signature (ext-apps 2.0.4,
 * `dist/src/app.d.ts`) is
 *   `callServerTool(params: CallToolRequest["params"], options?: RequestOptions): Promise<CallToolResult>`
 * and `CallToolBridge` is its structural subset, so an `App` is accepted as-is and mosaic takes no
 * runtime dependency on ext-apps. ext-apps reports a tool-level failure as `isError: true` in the
 * result and a transport failure by throwing: both become a `ToolError` here.
 *
 * The hook itself is written ONCE, over the four hook primitives it needs, and bound per runtime
 * (`@vantageos/mosaic/react/host`, `@vantageos/mosaic/preact/host`).
 */
import { type MosaicLocale, t } from "../i18n/strings.js";
import {
  type ConfigToolResult,
  type ConfigViewBridge,
  toolErrorText,
} from "../view-config/view-config.js";

/** Anything that can call a server tool: the ext-apps `App`, or a test double. */
export type CallToolBridge = ConfigViewBridge;

/** The tool result as the view receives it; `S` types `structuredContent` when the map says so. */
export type ToolCallResult<S = unknown> = Omit<ConfigToolResult, "structuredContent"> & {
  structuredContent?: S;
};

/** One tool of a tool map: its arguments, and optionally its `structuredContent`. */
export interface ToolDef {
  args: object;
  structuredContent?: unknown;
}

/** The untyped map: any tool name, any arguments. The default of `useCallTool`. */
export type ToolMap = Record<
  string,
  { args: Record<string, unknown>; structuredContent?: unknown }
>;

/** Constraint a caller's tool map meets (an `interface` works: no index signature is required). */
export type ToolMapOf<T> = { [K in keyof T]: ToolDef };

type StructuredOf<D> = D extends { structuredContent?: infer S } ? S : unknown;
type ArgsOf<T, N extends keyof T> = T[N] extends { args: infer A } ? A : never;

/** Failure of a tool call: the tool's `isError` result, a thrown error, or no bridge at all. */
export class ToolError extends Error {
  /** The tool that was called. */
  readonly toolName: string;
  /** The reason alone (the result's text blocks, or the thrown message), untrusted: text only. */
  readonly detail: string;
  /** The raw result when the tool answered `isError: true`; `undefined` when the call threw. */
  readonly result: ToolCallResult | undefined;
  override readonly cause: unknown;
  constructor(init: {
    toolName: string;
    detail: string;
    /** The visible, localized message. */
    message: string;
    result?: ToolCallResult;
    cause?: unknown;
  }) {
    super(init.message);
    this.name = "ToolError";
    this.toolName = init.toolName;
    this.detail = init.detail;
    this.result = init.result;
    this.cause = init.cause;
  }
}

/** A settled call: never a rejection, so a click handler cannot leak an unhandled one. */
export type ToolCallOutcome<S = unknown> =
  | { ok: true; data: ToolCallResult<S> }
  | { ok: false; error: ToolError };

export interface CallToolOptions {
  /** Locale of the `ToolError` message (default `en`). */
  locale?: MosaicLocale;
}

export interface CallOptions {
  /** A failure is returned to the caller but not stored in `error`: the caller decides what shows. */
  quiet?: boolean;
}

function failure(
  toolName: string,
  detail: string,
  locale: MosaicLocale,
  extra: { result?: ToolCallResult; cause?: unknown },
): ToolCallOutcome<never> {
  const message = `${t("ConfigView.error.toolFailed", locale)}: ${detail}`;
  return { ok: false, error: new ToolError({ toolName, detail, message, ...extra }) };
}

/**
 * One tool call through the bridge, settled: `{ ok: true, data }` or `{ ok: false, error }`.
 * No bridge fails visibly (a `ToolError` with the localized no-bridge detail), never silently.
 */
export async function runToolCall<S = unknown>(
  bridge: CallToolBridge | null | undefined,
  name: string,
  args: Record<string, unknown>,
  locale: MosaicLocale = "en",
): Promise<ToolCallOutcome<S>> {
  if (!bridge) {
    return failure(name, t("ConfigView.error.noBridge", locale), locale, {});
  }
  try {
    const res = await bridge.callServerTool({ name, arguments: args });
    if (res.isError) return failure(name, toolErrorText(res), locale, { result: res });
    return { ok: true, data: res as ToolCallResult<S> };
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    return failure(name, detail, locale, { cause: e });
  }
}

export interface UseCallToolResult<T extends ToolMapOf<T> = ToolMap> {
  /**
   * Calls `name` with `args`. Resolves with this call's own outcome, never rejects. The hook state
   * follows the LATEST call only: an earlier call settling later never overwrites it.
   */
  call<N extends keyof T & string>(
    name: N,
    args: ArgsOf<T, N>,
    options?: CallOptions,
  ): Promise<ToolCallOutcome<StructuredOf<T[N]>>>;
  /** The latest call's result; kept while a new call is pending, cleared by a failure. */
  data: ToolCallResult<StructuredOf<T[keyof T]>> | undefined;
  /** The latest call's failure; cleared when a new call starts. */
  error: ToolError | undefined;
  /** True while the latest call is in flight. */
  isPending: boolean;
  /** Clears data and error; a call in flight no longer touches the state. */
  reset(): void;
}

/** The hook primitives `useCallTool` is written over (React's and Preact's both fit). */
export interface CallToolHookPrimitives {
  useState<S>(initial: S | (() => S)): [S, (next: S | ((prev: S) => S)) => void];
  useRef<V>(initial: V): { current: V };
  useEffect(effect: () => undefined | (() => void), deps?: readonly unknown[]): void;
}

interface CallToolState {
  data: ToolCallResult | undefined;
  error: ToolError | undefined;
  isPending: boolean;
}

const IDLE: CallToolState = { data: undefined, error: undefined, isPending: false };

/** Binds the single `useCallTool` implementation to a runtime's hooks. */
export function createUseCallTool(hooks: CallToolHookPrimitives) {
  return function useCallTool<T extends ToolMapOf<T> = ToolMap>(
    bridge: CallToolBridge | null | undefined,
    options: CallToolOptions = {},
  ): UseCallToolResult<T> {
    const [state, setState] = hooks.useState<CallToolState>(IDLE);
    // What the stable `call` reads at call time: the latest bridge, locale and setter.
    const live = hooks.useRef({ bridge, locale: options.locale ?? "en", setState, mounted: true });
    live.current.bridge = bridge;
    live.current.locale = options.locale ?? "en";
    live.current.setState = setState;
    const seq = hooks.useRef(0);
    hooks.useEffect(() => {
      live.current.mounted = true;
      return () => {
        live.current.mounted = false;
      };
    }, []);
    const [api] = hooks.useState(() => {
      const update = (next: CallToolState | ((prev: CallToolState) => CallToolState)) => {
        if (live.current.mounted) live.current.setState(next);
      };
      async function call(
        name: string,
        args: Record<string, unknown>,
        callOptions: CallOptions = {},
      ): Promise<ToolCallOutcome> {
        seq.current += 1;
        const id = seq.current;
        update((prev) => ({ data: prev.data, error: undefined, isPending: true }));
        const outcome = await runToolCall(live.current.bridge, name, args, live.current.locale);
        if (id !== seq.current) return outcome;
        if (outcome.ok) update({ data: outcome.data, error: undefined, isPending: false });
        else if (callOptions.quiet) update((prev) => ({ ...prev, isPending: false }));
        else update({ data: undefined, error: outcome.error, isPending: false });
        return outcome;
      }
      function reset() {
        seq.current += 1;
        update(IDLE);
      }
      return { call, reset };
    });
    return {
      call: api.call as UseCallToolResult<T>["call"],
      reset: api.reset,
      data: state.data as UseCallToolResult<T>["data"],
      error: state.error,
      isPending: state.isPending,
    };
  };
}
