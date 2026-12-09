/**
 * Test double of the ext-apps `App` notification surface (`@modelcontextprotocol/ext-apps` 2.0.4,
 * `dist/src/app.d.ts`: `AppEventMap`, the `on*` setters, `addEventListener`). Test-only: imported
 * by `*.test.ts(x)` files, never by an entry.
 *
 * Two shapes, because a view meets both:
 * - `"listeners"` mirrors the SDK `EventDispatcher`: one `on<event>` slot with replace semantics,
 *   plus `addEventListener` listeners; a dispatch calls the slot, then the listeners in order.
 * - `"setters"` has the `on<event>` slots only (an `AppLike` without `addEventListener`).
 *
 * `fire(event, params)` delivers a notification the way the SDK does, under the SDK's own names
 * (`toolinput`, `toolinputpartial`, `toolresult`, `toolcancelled`).
 */
export const TOOL_EVENTS = [
  "toolinput",
  "toolinputpartial",
  "toolresult",
  "toolcancelled",
] as const;
export type ToolEventName = (typeof TOOL_EVENTS)[number];
type Handler = (params: unknown) => void;

export interface FakeToolApp {
  ontoolinput?: unknown;
  ontoolinputpartial?: unknown;
  ontoolresult?: unknown;
  ontoolcancelled?: unknown;
  addEventListener?: (event: ToolEventName, handler: Handler) => void;
  fire(event: ToolEventName, params: unknown): void;
}

export function fakeToolApp<T extends object = object>(
  mode: "listeners" | "setters",
  extra?: T,
): FakeToolApp & T {
  const slots = new Map<ToolEventName, Handler | undefined>();
  const listeners = new Map<ToolEventName, Handler[]>();
  const app = { ...(extra ?? {}) } as FakeToolApp & T;
  for (const event of TOOL_EVENTS) {
    Object.defineProperty(app, `on${event}`, {
      configurable: true,
      enumerable: true,
      get: () => slots.get(event),
      set: (h: Handler | undefined) => slots.set(event, h),
    });
  }
  if (mode === "listeners") {
    app.addEventListener = (event, handler) => {
      listeners.set(event, [...(listeners.get(event) ?? []), handler]);
    };
  }
  app.fire = (event, params) => {
    slots.get(event)?.(params);
    for (const l of [...(listeners.get(event) ?? [])]) l(params);
  };
  return app;
}
