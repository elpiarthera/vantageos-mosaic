/**
 * View tools — tools a view registers while it is open, so the assistant can act on it
 * (framework-neutral; React and Preact bind `useViewTool` to it in `runtimes/<runtime>/host`).
 *
 * SDK surface used (ext-apps 2.0.4, `dist/src/app.d.ts`), structurally, so mosaic takes no runtime
 * dependency on ext-apps:
 *   - `set onlisttools(cb: (params: ListToolsRequest["params"], extra) => Promise<ListToolsResult>)`
 *     (l.622) and `set oncalltool(cb: (params: CallToolRequest["params"], extra) =>
 *     Promise<CallToolResult>)` (l.575): the host's `tools/list` and `tools/call` requests reach
 *     these. Assigning replaces the previous handler, and the SDK throws when the app did not
 *     declare the `tools` capability (`new App(info, { tools: { listChanged: true } })`,
 *     `McpUiAppCapabilities.tools.listChanged`, `dist/src/spec.types.d.ts` l.408-411).
 *   - `sendToolListChanged(params?)` (l.279) sends `notifications/tools/list_changed`; called before
 *     the `ui/initialize` handshake it warns (throws under `strict`). `getHostCapabilities()`
 *     (l.300) is `undefined` until that handshake is done, so the registry notifies only once it is
 *     defined: before it, the host has not listed the tools yet and will list the current set.
 *
 * Rules:
 *   - ONE registry per app, installed on the app's two handler slots when it is created; call
 *     `getViewToolRegistry(app)` BEFORE `connect()` so no request is missed. A host that refuses the
 *     handlers gets a detached registry: registering still works, nothing is answered.
 *   - The input is validated by its Zod schema (through Standard Schema `~standard.validate`)
 *     before the handler runs; an invalid input is an `isError` result with a localized message
 *     naming the issues, and the handler never runs. The JSON schema the host lists is derived from
 *     the same Zod schema (Standard JSON Schema `~standard.jsonSchema.input`, draft 2020-12, as the
 *     SDK's own `registerTool` does), unless the definition gives `jsonSchema` explicitly.
 *   - A throwing or rejecting handler is an `isError` result, never an uncaught error.
 *   - A duplicate name is refused by a thrown error; the first registration stays.
 *   - Changes are announced by ONE `sendToolListChanged` per tick, and only when the listed set
 *     differs from the last one announced; a refused notification is retried on the next change.
 *
 * The description (and title) take a string, or `{ en, fr }` rendered "EN / FR": a tool's
 * definition must not depend on the locale, since a host asks the user's approval per definition.
 */
import type { z } from "zod";
import { type MosaicLocale, t } from "../i18n/strings.js";
import type { ToolCallResult } from "./call-tool.js";

/** The slice of the ext-apps `App` the registry uses. Every member is optional for the host. */
export interface ViewToolsAppLike {
  onlisttools?: unknown;
  oncalltool?: unknown;
  sendToolListChanged?: unknown;
  getHostCapabilities?: unknown;
  getHostContext?(): { locale?: string } | undefined;
}

/** A user-facing text: one string, or both languages (listed as "EN / FR"). */
export type ViewToolText = string | { en: string; fr: string };

/** MCP tool annotations (hints to the host; none is enforced). */
export interface ViewToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

/** What a handler may return: a tool result, a text (one text block), or nothing (no content). */
export type ViewToolReturn = ToolCallResult | string | undefined;

export interface ViewToolCallContext {
  /** The tool's name. */
  name: string;
  /** The host's locale, reduced to the ones mosaic speaks. */
  locale: MosaicLocale;
  /** The SDK's request `extra` (abort signal, request id...), as received. */
  extra: unknown;
}

export interface ViewToolDefinition<S extends z.ZodType = z.ZodType> {
  /** Unique per app. */
  name: string;
  title?: ViewToolText;
  description: ViewToolText;
  /** Validates the arguments before the handler runs; its output is the handler's input. */
  inputSchema: S;
  /** The JSON schema the host lists, when it must differ from the one derived from `inputSchema`. */
  jsonSchema?: Record<string, unknown>;
  annotations?: ViewToolAnnotations;
  _meta?: Record<string, unknown>;
  handler(
    input: z.output<S>,
    context: ViewToolCallContext,
  ): ViewToolReturn | Promise<ViewToolReturn>;
}

/** A tool as the host lists it (`tools/list`). */
export interface ListedViewTool {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: ViewToolAnnotations;
  _meta?: Record<string, unknown>;
}

export interface ViewToolCallParams {
  name: string;
  arguments?: Record<string, unknown>;
}

export interface ViewToolRegistry {
  /** False when the host refused the handlers: tools register, nothing is answered. */
  readonly attached: boolean;
  /** Registers a tool; returns its unregister function. Throws on a duplicate or invalid tool. */
  // biome-ignore lint/suspicious/noExplicitAny: any tool's schema; each call is typed by its own
  register<S extends z.ZodType<any>>(tool: ViewToolDefinition<S>): () => void;
  subscribe(listener: () => void): () => void;
  /** The listed tools, in registration order: a frozen array, replaced on each change. */
  getSnapshot(): readonly ListedViewTool[];
  /** The `tools/list` answer. */
  list(): { tools: ListedViewTool[] };
  /** The `tools/call` answer: never rejects. */
  call(params: ViewToolCallParams, extra?: unknown): Promise<ToolCallResult>;
  /** Resolves once the pending list-changed notification, if any, has been sent and answered. */
  flush(): Promise<void>;
}

type StandardIssue = { message: string; path?: ReadonlyArray<PropertyKey | { key: PropertyKey }> };
type StandardResult = { value: unknown; issues?: undefined } | { issues: readonly StandardIssue[] };
interface StandardProps {
  validate(value: unknown): StandardResult | Promise<StandardResult>;
  jsonSchema?: { input(options: { target: string }): Record<string, unknown> };
}

interface Entry {
  listed: ListedViewTool;
  standard: StandardProps;
  handler: (input: unknown, context: ViewToolCallContext) => unknown;
}

const asText = (text: ViewToolText): string =>
  typeof text === "string" ? text : `${text.en} / ${text.fr}`;

/** French typography puts a space before a colon. */
const colon = (locale: MosaicLocale) => (locale === "fr" ? " : " : ": ");

const errorResult = (text: string): ToolCallResult => ({
  isError: true,
  content: [{ type: "text", text }],
});

function issuesText(issues: readonly StandardIssue[], locale: MosaicLocale): string {
  return issues
    .map((issue) => {
      const path = (issue.path ?? [])
        .map((p) => String(typeof p === "object" && p !== null ? p.key : p))
        .join(".");
      return path ? `${path}${colon(locale)}${issue.message}` : issue.message;
    })
    .join("; ");
}

function toResult(value: ViewToolReturn): ToolCallResult {
  if (value === undefined) return { content: [] };
  if (typeof value === "string") return { content: [{ type: "text", text: value }] };
  return { ...value, content: value.content ?? [] };
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

function jsonSchemaOf(name: string, standard: StandardProps): Record<string, unknown> {
  if (!standard.jsonSchema) {
    throw new Error(
      `View tool "${name}": its input schema cannot produce a JSON schema; pass \`jsonSchema\`.`,
    );
  }
  return standard.jsonSchema.input({ target: "draft-2020-12" });
}

class Registry implements ViewToolRegistry {
  readonly attached: boolean;
  readonly #app: ViewToolsAppLike;
  readonly #entries = new Map<string, Entry>();
  readonly #listeners = new Set<() => void>();
  #snapshot: readonly ListedViewTool[] = Object.freeze([]);
  /** Signature of the tool set the host knows (announced, or listed after the handshake). */
  #known: string | undefined = JSON.stringify([]);
  #scheduled = false;
  #inFlight: Promise<void> | undefined;
  #dirty = false;

  constructor(app: ViewToolsAppLike) {
    this.#app = app;
    let attached = false;
    try {
      app.onlisttools = async () => this.list();
      app.oncalltool = async (params: ViewToolCallParams, extra?: unknown) =>
        this.call(params, extra);
      attached = true;
    } catch {
      // No tools capability on this host: the view works as before, nothing is answered.
    }
    this.attached = attached;
  }

  // biome-ignore lint/suspicious/noExplicitAny: see the interface
  register<S extends z.ZodType<any>>(tool: ViewToolDefinition<S>): () => void {
    const name = tool.name;
    if (typeof name !== "string" || name.length === 0) {
      throw new Error("View tool: a tool needs a non-empty name.");
    }
    if (this.#entries.has(name)) {
      throw new Error(
        `View tool "${name}" is already registered on this app: tool names are unique per view.`,
      );
    }
    const standard = (tool.inputSchema as unknown as { "~standard"?: StandardProps })["~standard"];
    if (!standard || typeof standard.validate !== "function") {
      throw new Error(`View tool "${name}": \`inputSchema\` must be a Zod schema.`);
    }
    const inputSchema = tool.jsonSchema ?? jsonSchemaOf(name, standard);
    if (inputSchema.type !== "object") {
      throw new Error(
        `View tool "${name}": the input must be an object schema (MCP tools take named arguments).`,
      );
    }
    const listed: ListedViewTool = {
      name,
      ...(tool.title !== undefined ? { title: asText(tool.title) } : {}),
      description: asText(tool.description),
      inputSchema,
      ...(tool.annotations ? { annotations: tool.annotations } : {}),
      ...(tool._meta ? { _meta: tool._meta } : {}),
    };
    const entry: Entry = {
      listed,
      standard,
      handler: tool.handler as Entry["handler"],
    };
    this.#entries.set(name, entry);
    this.#changed();
    return () => {
      if (this.#entries.get(name) !== entry) return;
      this.#entries.delete(name);
      this.#changed();
    };
  }

  subscribe(listener: () => void): () => void {
    const own = () => listener();
    this.#listeners.add(own);
    return () => {
      this.#listeners.delete(own);
    };
  }

  getSnapshot(): readonly ListedViewTool[] {
    return this.#snapshot;
  }

  list(): { tools: ListedViewTool[] } {
    return { tools: [...this.#snapshot] };
  }

  async call(params: ViewToolCallParams, extra?: unknown): Promise<ToolCallResult> {
    const locale = this.#locale();
    const name = params?.name;
    const entry = typeof name === "string" ? this.#entries.get(name) : undefined;
    if (!entry) {
      return errorResult(`${t("ConfigView.error.unknownTool", locale)}${colon(locale)}${name}`);
    }
    try {
      const args = params.arguments ?? {};
      const parsed = await entry.standard.validate(isRecord(args) ? args : {});
      if (parsed.issues) {
        return errorResult(
          `${t("ConfigView.error.invalidToolInput", locale)} (${entry.listed.name})${colon(locale)}${issuesText(parsed.issues, locale)}`,
        );
      }
      const value = await entry.handler(parsed.value, { name: entry.listed.name, locale, extra });
      return toResult(value as ViewToolReturn);
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      return errorResult(`${t("ConfigView.error.toolFailed", locale)}${colon(locale)}${detail}`);
    }
  }

  async flush(): Promise<void> {
    while (this.#scheduled || this.#inFlight) {
      if (this.#inFlight) await this.#inFlight;
      else await Promise.resolve();
    }
  }

  #locale(): MosaicLocale {
    try {
      const locale = this.#app.getHostContext?.()?.locale;
      return typeof locale === "string" && locale.toLowerCase().startsWith("fr") ? "fr" : "en";
    } catch {
      return "en";
    }
  }

  #changed(): void {
    this.#snapshot = Object.freeze([...this.#entries.values()].map((e) => e.listed));
    for (const l of [...this.#listeners]) l();
    if (this.#scheduled) return;
    this.#scheduled = true;
    queueMicrotask(() => {
      this.#scheduled = false;
      this.#notify();
    });
  }

  /** Order-free: the host reads a set of tools, not a sequence. */
  #signature(): string {
    return JSON.stringify([...this.#snapshot].sort((a, b) => (a.name < b.name ? -1 : 1)));
  }

  #notify(): void {
    if (this.#inFlight) {
      // One follow-up once the pending notification is answered, carrying the latest set.
      this.#dirty = true;
      return;
    }
    const signature = this.#signature();
    if (signature === this.#known) return;
    const app = this.#app;
    const send = app.sendToolListChanged;
    const caps = app.getHostCapabilities;
    let connected = false;
    try {
      connected = typeof caps === "function" && caps.call(app) !== undefined;
    } catch {
      connected = false;
    }
    // Before the handshake the host has listed nothing yet: it will list the current set.
    if (!connected) {
      this.#known = signature;
      return;
    }
    if (typeof send !== "function") return;
    this.#known = signature;
    let sent: Promise<unknown>;
    try {
      sent = Promise.resolve(send.call(app));
    } catch (e) {
      sent = Promise.reject(e);
    }
    const settled: Promise<void> = sent.then(
      () => undefined,
      () => {
        // Refused or lost: what the host knows is unknown, so the next change announces again.
        if (this.#known === signature) this.#known = undefined;
      },
    );
    this.#inFlight = settled;
    void settled.then(() => {
      this.#inFlight = undefined;
      if (this.#dirty) {
        this.#dirty = false;
        this.#notify();
      }
    });
  }
}

/** A registry installed on `app` (see `getViewToolRegistry` for the one shared per app). */
export function createViewToolRegistry(app: ViewToolsAppLike): ViewToolRegistry {
  return new Registry(app);
}

const registries = new WeakMap<object, ViewToolRegistry>();

/**
 * The view-tool registry of an app: one per `App`, created (and installed on `onlisttools` /
 * `oncalltool`) on first use. Call it before `connect()`.
 */
export function getViewToolRegistry(app: ViewToolsAppLike): ViewToolRegistry {
  let registry = registries.get(app);
  if (!registry) {
    registry = createViewToolRegistry(app);
    registries.set(app, registry);
  }
  return registry;
}

/** The hook primitives `useViewTool` is written over (React's and Preact's both fit). */
export interface ViewToolHookPrimitives {
  useRef<V>(initial: V): { current: V };
  useEffect(effect: () => undefined | (() => void), deps?: readonly unknown[]): void;
}

export type UseViewTool = <S extends z.ZodType>(
  app: ViewToolsAppLike | null | undefined,
  tool: ViewToolDefinition<S>,
) => void;

/**
 * Builds `useViewTool` over a runtime's hooks. The tool is registered on mount and unregistered
 * on unmount. The handler is read at call time, so the latest one runs without re-registering;
 * the tool is re-registered only when its name, texts, annotations, `_meta` or `jsonSchema`
 * change. `inputSchema` is read at registration: declare it outside the component.
 * A duplicate name throws from the effect (an error boundary sees it). No app: nothing happens.
 */
export function createUseViewTool(hooks: ViewToolHookPrimitives): UseViewTool {
  return function useViewTool<S extends z.ZodType>(
    app: ViewToolsAppLike | null | undefined,
    tool: ViewToolDefinition<S>,
  ): void {
    const live = hooks.useRef(tool);
    live.current = tool;
    const signature = JSON.stringify([
      tool.title ?? null,
      tool.description,
      tool.annotations ?? null,
      tool._meta ?? null,
      tool.jsonSchema ?? null,
    ]);
    hooks.useEffect(() => {
      if (!app) return undefined;
      const current = live.current;
      return getViewToolRegistry(app).register({
        ...current,
        handler: (input, context) => live.current.handler(input, context),
      });
    }, [app, tool.name, signature]);
  };
}
