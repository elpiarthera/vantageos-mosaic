/**
 * `useViewState` and `<ModelContext>` bound to React. The logic is the single framework-neutral
 * store in `host/view-model-context.ts`; this file only wires React's hooks and context to it.
 */
import {
  type ReactElement,
  type ReactNode,
  createContext,
  createElement,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { HostAppLike } from "../../../host/host-context.js";
import type { ModelContextBlock } from "../../../host/model-context.js";
import {
  type ViewModelContextStore,
  createContributionId,
  createUseViewState,
  viewModelContextStore,
} from "../../../host/view-model-context.js";

/**
 * View state that the model sees: `[state, setState]` like `useState`, stored per app (it survives
 * the remount of the component, and every component using the same key shares it), and mirrored to
 * the host through `ui/update-model-context` (one coalesced update per burst of changes).
 * The value must be JSON-serializable.
 */
export const useViewState = createUseViewState({ useState, useEffect });

interface Scope {
  store: ViewModelContextStore;
  parentId: string | null;
}

const ScopeContext = createContext<Scope | null>(null);

export interface ModelContextProps {
  /** The ext-apps `App`. Optional below another `<ModelContext>`: the nearest one's app is used. */
  app?: HostAppLike | null;
  /** What this part of the view tells the model (`textBlock`, `structuredContentBlock`, …). */
  blocks: readonly ModelContextBlock[];
  children?: ReactNode;
}

/**
 * Declares the model-context blocks this part of the view contributes. Nested `<ModelContext>`
 * compose in tree order (a parent's blocks, then its children's, siblings in the order they
 * mounted) into ONE `ui/update-model-context`, followed by the view state. Unmounting removes the
 * contribution and re-emits the composition.
 */
export function ModelContext({ app, blocks, children }: ModelContextProps): ReactElement {
  const scope = useContext(ScopeContext);
  const store = app
    ? viewModelContextStore(app)
    : (scope?.store ?? viewModelContextStore(undefined));
  const parentId = scope && scope.store === store ? scope.parentId : null;
  const [id] = useState(createContributionId);
  // Re-register on a change of CONTENT, not of array identity.
  const signature = JSON.stringify(blocks);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `signature` stands for `blocks` (content, not identity)
  useEffect(() => {
    store.setContribution(id, parentId, blocks);
  }, [store, id, parentId, signature]);
  // Removal is a separate effect so a content change keeps the contribution's position.
  useEffect(() => () => store.removeContribution(id), [store, id]);
  const value = useMemo<Scope>(() => ({ store, parentId: id }), [store, id]);
  return createElement(ScopeContext.Provider, { value }, children);
}
