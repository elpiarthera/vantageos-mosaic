/**
 * View state and declarative model context — the framework-neutral store behind `useViewState`
 * and `<ModelContext>` (React and Preact bind to it in `runtimes/<runtime>/host`).
 *
 * What the user sees in a view is made visible to the assistant through ONE channel,
 * `ui/update-model-context`:
 *   - ext-apps 2.0.4 `App.updateModelContext(params, options?)` (dist/src/app.d.ts l.944):
 *     "Only the last update is sent; each call overwrites any previous context" (l.898-899).
 *   - openai-mcp-ext-spec.md l.945: the call is idempotent per app instance; an empty `content`
 *     array clears the context.
 * So the store never sends a delta: every update is the WHOLE composition (contributed blocks in
 * tree order, then the view state), built with `buildModelContext`, and the composition is sent
 * only when it differs from the last one the host accepted.
 *
 * Sending discipline (no update storm):
 *   - a burst of synchronous changes is coalesced into one update, sent on the next microtask;
 *   - while an update is in flight, later changes wait for it, then ONE follow-up carries the
 *     latest composition (single flight, latest wins);
 *   - a composition equal to the last one sent is not sent;
 *   - a refused update is forgotten, so the next change sends the composition again.
 *
 * Persistence: ext-apps 2.0.4 offers NO view-state persistence API (no `viewState`/`widgetState`;
 * the host context fields are toolInfo, theme, styles, displayMode, availableDisplayModes,
 * containerDimensions, locale, timeZone, userAgent, platform, deviceCapabilities, safeAreaInsets —
 * dist/src/spec.types.d.ts l.225-287). The store therefore keeps the view state for the life of the
 * app instance (one store per `App`): it survives the remount of any component, not a reload of
 * the view's iframe.
 */
import type { HostAppLike, ModelContextParams } from "./host-context.js";
import {
  type ModelContextBlock,
  buildModelContext,
  structuredContentBlock,
} from "./model-context.js";

/** Key under which the view state travels in `structuredContent`. */
export const VIEW_STATE_KEY = "viewState";

/** The view state: one JSON-serializable value per key. */
export type ViewStateRecord = Readonly<Record<string, unknown>>;

/** `useState`-style action: the next value, or a function of the current one. */
export type ViewStateAction<T> = T | ((previous: T) => T);

export interface ViewModelContextStore {
  /** Subscribe to view-state changes; the listener receives the key that changed. */
  subscribe(listener: (key: string) => void): () => void;
  /** The current view state: a frozen record, replaced (never mutated) on each change. */
  getSnapshot(): ViewStateRecord;
  has(key: string): boolean;
  get(key: string): unknown;
  /** Sets one key. A value identical (`Object.is`) to the current one is not a change. */
  set(key: string, value: unknown): void;
  /**
   * Registers or replaces a contribution. `parentId` is the id of the nearest enclosing
   * contribution (`null` at the root). A contribution keeps its position when it is replaced.
   */
  setContribution(id: string, parentId: string | null, blocks: readonly ModelContextBlock[]): void;
  removeContribution(id: string): void;
  /** The update the host would receive now. */
  compose(): ModelContextParams;
  /** Resolves once the pending update, if any, has been sent and answered. */
  flush(): Promise<void>;
}

/**
 * The composition rule: contributed blocks in order, then the view state — as
 * `structuredContent.viewState` and, for hosts that read only `content`, as its serialized text
 * block hidden from the user (`structuredContentBlock`, spec l.1072). Nothing at all is
 * `{ content: [] }`, which clears the context.
 */
export function composeViewModelContext(
  blocks: readonly ModelContextBlock[],
  viewState: ViewStateRecord,
): ModelContextParams {
  if (Object.keys(viewState).length === 0) return buildModelContext({ blocks: [...blocks] });
  const structuredContent = { [VIEW_STATE_KEY]: viewState };
  return buildModelContext({
    blocks: [...blocks, structuredContentBlock(structuredContent)],
    structuredContent,
  });
}

let contributionSeq = 0;

/** A fresh contribution id, unique in the page. */
export function createContributionId(): string {
  contributionSeq += 1;
  return `mosaic-mc-${contributionSeq}`;
}

interface Contribution {
  parentId: string | null;
  blocks: readonly ModelContextBlock[];
  /** First-registration sequence: siblings compose in this order. */
  order: number;
}

/** Signature of the empty composition: nothing on screen is the state a view starts from. */
const EMPTY = JSON.stringify(composeViewModelContext([], {}));

class Store implements ViewModelContextStore {
  readonly #app: HostAppLike | undefined;
  #state: ViewStateRecord = Object.freeze({});
  readonly #listeners = new Set<(key: string) => void>();
  readonly #contributions = new Map<string, Contribution>();
  #nextOrder = 0;
  /** Signature of the last composition the host accepted (or is being sent). */
  #lastSent: string | undefined = EMPTY;
  #scheduled = false;
  #inFlight: Promise<void> | undefined;
  #dirty = false;

  constructor(app: HostAppLike | undefined) {
    this.#app = app;
  }

  subscribe(listener: (key: string) => void): () => void {
    const entry = (key: string) => listener(key);
    this.#listeners.add(entry);
    return () => {
      this.#listeners.delete(entry);
    };
  }

  getSnapshot(): ViewStateRecord {
    return this.#state;
  }

  has(key: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.#state, key);
  }

  get(key: string): unknown {
    return this.has(key) ? this.#state[key] : undefined;
  }

  set(key: string, value: unknown): void {
    if (this.has(key) && Object.is(this.#state[key], value)) return;
    this.#state = Object.freeze({ ...this.#state, [key]: value });
    this.#schedule();
    for (const l of [...this.#listeners]) l(key);
  }

  setContribution(id: string, parentId: string | null, blocks: readonly ModelContextBlock[]): void {
    const previous = this.#contributions.get(id);
    this.#contributions.set(id, {
      parentId,
      blocks,
      order: previous?.order ?? this.#nextOrder++,
    });
    this.#schedule();
  }

  removeContribution(id: string): void {
    if (this.#contributions.delete(id)) this.#schedule();
  }

  compose(): ModelContextParams {
    const children = new Map<string | null, Array<[string, Contribution]>>();
    for (const [id, c] of this.#contributions) {
      // A contribution whose parent is not registered composes at the root, never dropped.
      const parent = c.parentId !== null && this.#contributions.has(c.parentId) ? c.parentId : null;
      const list = children.get(parent) ?? [];
      list.push([id, c]);
      children.set(parent, list);
    }
    const blocks: ModelContextBlock[] = [];
    const visited = new Set<string>();
    const add = (id: string, c: Contribution) => {
      if (visited.has(id)) return;
      visited.add(id);
      blocks.push(...c.blocks);
      visit(id);
    };
    const visit = (parent: string | null) => {
      const list = children.get(parent);
      if (!list) return;
      list.sort((a, b) => a[1].order - b[1].order);
      for (const [id, c] of list) add(id, c);
    };
    visit(null);
    // What the root never reaches hangs from a parent cycle. The cycle is cut where climbing the
    // parents first comes back on itself, and that member composes at the root: never dropped.
    for (const id of this.#contributions.keys()) {
      if (visited.has(id)) continue;
      const climbed = new Set<string>();
      let top = id;
      let c = this.#contributions.get(top);
      while (c && c.parentId !== null && !climbed.has(top)) {
        climbed.add(top);
        top = c.parentId;
        c = this.#contributions.get(top);
      }
      if (c) add(top, c);
    }
    return composeViewModelContext(blocks, this.#state);
  }

  async flush(): Promise<void> {
    while (this.#scheduled || this.#inFlight) {
      if (this.#inFlight) await this.#inFlight;
      else await Promise.resolve();
    }
  }

  #schedule(): void {
    if (!this.#app || this.#scheduled) return;
    this.#scheduled = true;
    queueMicrotask(() => {
      this.#scheduled = false;
      this.#pump();
    });
  }

  #pump(): void {
    const app = this.#app;
    if (!app) return;
    if (this.#inFlight) {
      this.#dirty = true;
      return;
    }
    const params = this.compose();
    const signature = JSON.stringify(params);
    if (signature === this.#lastSent) return;
    this.#lastSent = signature;
    this.#inFlight = app.updateModelContext(params).then(
      () => undefined,
      () => {
        // Refused or lost: the host's context is unknown, so the next change sends again.
        if (this.#lastSent === signature) this.#lastSent = undefined;
      },
    );
    void this.#inFlight.then(() => {
      this.#inFlight = undefined;
      if (this.#dirty) {
        this.#dirty = false;
        this.#pump();
      }
    });
  }
}

const stores = new WeakMap<HostAppLike, ViewModelContextStore>();
let detached: ViewModelContextStore | undefined;

/**
 * The store of an app: one per `App` instance, so every component of the view shares it and its
 * state outlives any component. With no app, a single detached store keeps the state locally and
 * sends nothing.
 */
export function viewModelContextStore(app: HostAppLike | null | undefined): ViewModelContextStore {
  if (!app) {
    detached ??= new Store(undefined);
    return detached;
  }
  let store = stores.get(app);
  if (!store) {
    store = new Store(app);
    stores.set(app, store);
  }
  return store;
}

/** The slice of a runtime's hooks `useViewState` needs (React and Preact both provide it). */
export interface ViewStateHooks {
  useState<S>(initial: S | (() => S)): [S, (next: S | ((prev: S) => S)) => void];
  useEffect(effect: () => undefined | (() => void), deps?: readonly unknown[]): void;
}

export type UseViewState = <T>(
  app: HostAppLike | null | undefined,
  key: string,
  initial: T | (() => T),
) => readonly [T, (action: ViewStateAction<T>) => void];

/**
 * Builds `useViewState` over a runtime's hooks. The value lives in the app's store: it is part of
 * the model context, shared by every component using the same key, and kept across remounts.
 * `initial` (a value, or a function called once) applies only while the key holds no value; it is
 * written to the store on mount, so the model sees the state the user sees from the first render.
 */
export function createUseViewState(hooks: ViewStateHooks): UseViewState {
  return function useViewState<T>(
    app: HostAppLike | null | undefined,
    key: string,
    initial: T | (() => T),
  ) {
    const store = viewModelContextStore(app);
    const [fallback] = hooks.useState<T>(initial);
    const [, rerender] = hooks.useState(0);
    const value = (store.has(key) ? store.get(key) : fallback) as T;
    // One mutable holder per hook instance: the setter is stable and always reads the current
    // store and key; `rendered` is what this instance last showed.
    const [live] = hooks.useState(() => ({ store, key, fallback, rendered: value as unknown }));
    live.store = store;
    live.key = key;
    live.rendered = value;
    hooks.useEffect(() => {
      const off = store.subscribe((changed) => {
        if (changed === key) rerender((n) => n + 1);
      });
      if (!store.has(key)) store.set(key, fallback);
      // Another component may have set the key between this render and this subscription.
      else if (!Object.is(store.get(key), live.rendered)) rerender((n) => n + 1);
      return off;
    }, [store, key]);
    const [setState] = hooks.useState(() => (action: ViewStateAction<T>) => {
      const current = (live.store.has(live.key) ? live.store.get(live.key) : live.fallback) as T;
      const next = typeof action === "function" ? (action as (previous: T) => T)(current) : action;
      live.store.set(live.key, next);
    });
    return [value, setState] as const;
  };
}
