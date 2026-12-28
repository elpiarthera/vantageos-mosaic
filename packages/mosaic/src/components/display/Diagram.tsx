// i18nKeys: Diagram.title, Diagram.empty.message, Diagram.loading, Diagram.rendering, Diagram.error.invalidProps, Diagram.error.render, Diagram.error.remoteContent, Diagram.source.label, Diagram.edit.open, Diagram.edit.field, Diagram.edit.save, Diagram.edit.cancel, Diagram.edit.saving

/*
 * The Mermaid render step below (a fresh id per render, `mermaid.render(id, source)`, the returned
 * SVG inserted into the view, the error kept as text) adapts the pattern of
 * mcp-use/mcp-diagram-builder, views/diagram-renderer/DiagramRenderer.tsx @ 1de6f40b:
 *
 *   MIT License (package.json "license": "MIT"; the repository ships no LICENSE file naming a
 *   copyright holder). Copyright (c) mcp-use contributors.
 *   Permission is hereby granted, free of charge, to any person obtaining a copy of this software
 *   and associated documentation files (the "Software"), to deal in the Software without
 *   restriction, including without limitation the rights to use, copy, modify, merge, publish,
 *   distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
 *   Software is furnished to do so, subject to the following conditions: The above copyright
 *   notice and this permission notice shall be included in all copies or substantial portions of
 *   the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 *   IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A
 *   PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
 *   LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
 *   OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
 *   DEALINGS IN THE SOFTWARE.
 *
 * Differences: the reference initialises Mermaid with securityLevel "loose"; here it is always
 * "strict" (Diagram.logic.ts `mermaidConfig`), the SVG goes through a second DOMPurify pass before
 * insertion, `initialize` + `render` run as one step of a serial queue (Mermaid's config is global,
 * so two views with different themes cannot interleave), a result that arrives after the source or
 * theme changed is dropped, and colours come from @vantageos/mosaic-tokens instead of Mermaid's
 * built-in "dark" theme. `bindFunctions` is never called: no diagram callback is bound.
 */

import mermaid from "mermaid";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { CallToolBridge } from "../../host/call-tool.js";
import type { MosaicLocale } from "../../i18n/strings.js";
import { EmptyState } from "../../runtimes/react/components/display/EmptyState.js";
import { Skeleton } from "../../runtimes/react/components/display/Skeleton.js";
import { useCallTool } from "../../runtimes/react/host/use-call-tool.js";
import { diagramT } from "./Diagram.i18n.js";
import {
  type DiagramMermaidConfig,
  DiagramRemoteContentError,
  type ParsedDiagramImages,
  assertNoRemoteContent,
  editedSource,
  mermaidConfig,
  presentSource,
  sanitizeDiagramSvg,
} from "./Diagram.logic.js";
import {
  DIAGRAM_SOURCE_MAX_LENGTH,
  type DiagramEdit,
  type DiagramProps,
  DiagramPropsSchema,
} from "./Diagram.schema.js";

export type DiagramViewProps = DiagramProps & {
  /**
   * The bridge the edit is sent through (the ext-apps `App`, or anything with `callServerTool`).
   * Without it, saving an edit shows the "no host bridge" error.
   */
  app?: CallToolBridge | null;
};

type RenderView =
  | { status: "rendering" }
  | { status: "ready"; svg: string; diagramType: string }
  | { status: "error"; message: string }
  | { status: "refused" };

let renderCount = 0;
let queue: Promise<unknown> = Promise.resolve();

/**
 * One Mermaid render, run after every earlier one has settled. `initialize` and `render` form one
 * step: Mermaid's config is global, so this is what keeps each render on its own config. Each
 * render gets a fresh id, unique across every Diagram on the page. The source is parsed first, and
 * refused when drawing it would load an address: Mermaid draws in the live page.
 */
function renderSerially(
  source: string,
  config: DiagramMermaidConfig,
): Promise<{ svg: string; diagramType: string }> {
  renderCount += 1;
  const id = `mosaic-diagram-${renderCount}`;
  const step = queue.then(async () => {
    mermaid.initialize(config);
    const { db } = await mermaid.mermaidAPI.getDiagramFromText(source);
    assertNoRemoteContent(source, db as ParsedDiagramImages);
    return mermaid.render(id, source);
  });
  queue = step.catch(() => undefined);
  return step;
}

/**
 * Diagram — a process diagram drawn by Mermaid from its source, always with
 * `securityLevel: "strict"` (Diagram.logic.ts). Colours follow the host theme through
 * @vantageos/mosaic-tokens; the diagram re-renders when the source or the theme changes. A Mermaid
 * parse error renders the error state with the parser's message. A source that would load an address
 * (an image, a style) is not drawn: the view says why. The source stays reachable
 * without the SVG (a disclosure holding the text). With `edit`, the user edits the source and the
 * new source goes to `edit.tool` through `useCallTool`; on success the diagram re-renders from the
 * source the tool returned in `structuredContent[edit.argument]`, else from the submitted one.
 */
export function Diagram(raw: DiagramViewProps) {
  const { app, ...props } = raw;
  const parsed = DiagramPropsSchema.safeParse(props);
  const locale: MosaicLocale = (props as { locale?: string }).locale === "fr" ? "fr" : "en";
  const p = parsed.success ? parsed.data : undefined;
  const propSource = presentSource(p?.source);

  // An accepted edit, kept while the host still sends the source it replaced.
  const [edited, setEdited] = useState<{ base: string | undefined; value: string } | null>(null);
  const source = edited !== null && edited.base === propSource ? edited.value : propSource;
  const drawSource = p && !p.loading ? source : undefined;
  const theme = p?.theme ?? "light";

  const figureRef = useRef<HTMLElement>(null);
  const [view, setView] = useState<RenderView>({ status: "rendering" });
  const [draft, setDraft] = useState<string | null>(null);
  const tool = useCallTool(app, { locale });

  useEffect(() => {
    if (drawSource === undefined) return undefined;
    const figure = figureRef.current as HTMLElement;
    const read = (name: string) =>
      getComputedStyle(figure).getPropertyValue(`--mosaic-color-${name}`).trim();
    let current = true;
    setView({ status: "rendering" });
    renderSerially(
      drawSource,
      mermaidConfig(theme, read, mermaid.mermaidAPI.defaultConfig.secure),
    ).then(
      (result) => {
        if (current) {
          setView({
            status: "ready",
            svg: sanitizeDiagramSvg(result.svg),
            diagramType: result.diagramType,
          });
        }
      },
      (error: unknown) => {
        if (!current) return;
        if (error instanceof DiagramRemoteContentError) setView({ status: "refused" });
        else {
          setView({
            status: "error",
            message: error instanceof Error ? error.message : String(error),
          });
        }
      },
    );
    return () => {
      current = false;
    };
  }, [drawSource, theme]);

  if (!p) {
    return <div role="alert">{diagramT("Diagram.error.invalidProps", locale)}</div>;
  }
  if (p.loading) {
    return (
      <div aria-busy="true" aria-label={diagramT("Diagram.loading", p.locale)}>
        <Skeleton variant="rect" height={240} locale={p.locale} />
      </div>
    );
  }
  if (source === undefined) {
    return <EmptyState title={diagramT("Diagram.empty.message", p.locale)} locale={p.locale} />;
  }

  const name = p.ariaLabel ?? p.title ?? diagramT("Diagram.title", p.locale);
  const t = (key: Parameters<typeof diagramT>[0]) => diagramT(key, p.locale);

  function openEditor(current: string) {
    tool.reset();
    setDraft(current);
  }

  function closeEditor() {
    tool.reset();
    setDraft(null);
  }

  async function save(edit: DiagramEdit, text: string, base: string | undefined) {
    const outcome = await tool.call(edit.tool, { [edit.argument]: text });
    if (!outcome.ok) return;
    setEdited({ base, value: editedSource(outcome.data, edit.argument, text) });
    setDraft(null);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>, edit: DiagramEdit, text: string) {
    event.preventDefault();
    if (presentSource(text) === undefined) return;
    void save(edit, text, propSource);
  }

  const edit = p.edit;
  return (
    <figure
      ref={figureRef}
      aria-label={name}
      aria-busy={view.status === "rendering"}
      lang={p.locale}
      data-theme={p.theme}
      data-diagram-type={view.status === "ready" ? view.diagramType : undefined}
      className="m-0 flex flex-col gap-2 rounded-lg border border-slate-200 p-2"
    >
      {p.title !== undefined ? (
        <figcaption className="text-sm font-medium">{p.title}</figcaption>
      ) : null}
      {edit && draft === null ? (
        <button
          type="button"
          onClick={() => openEditor(source)}
          className="self-end rounded border border-slate-300 px-2 py-1 text-xs"
        >
          {t("Diagram.edit.open")}
        </button>
      ) : null}
      {view.status === "refused" ? (
        <p role="alert" className="m-0 rounded border border-red-300 p-2 text-sm">
          {t("Diagram.error.remoteContent")}
        </p>
      ) : view.status === "error" ? (
        <div role="alert" className="rounded border border-red-300 p-2 text-sm">
          <p className="m-0">{t("Diagram.error.render")}</p>
          <pre className="m-0 whitespace-pre-wrap text-xs">{view.message}</pre>
        </div>
      ) : view.status === "ready" ? (
        <div
          role="img"
          aria-label={name}
          className="flex justify-center overflow-auto"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: Mermaid strict output, re-sanitised by DOMPurify (sanitizeDiagramSvg)
          dangerouslySetInnerHTML={{ __html: view.svg }}
        />
      ) : (
        <output className="m-0 block text-sm">{t("Diagram.rendering")}</output>
      )}
      {edit && draft !== null ? (
        <form onSubmit={(event) => onSubmit(event, edit, draft)} className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-sm">
            {t("Diagram.edit.field")}
            <textarea
              value={draft}
              maxLength={DIAGRAM_SOURCE_MAX_LENGTH}
              rows={8}
              spellCheck={false}
              onChange={(event) => setDraft(event.currentTarget.value)}
              className="rounded border border-slate-300 p-2 font-mono text-xs"
            />
          </label>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={tool.isPending || presentSource(draft) === undefined}
              className="rounded border border-slate-300 px-2 py-1 text-xs"
            >
              {t("Diagram.edit.save")}
            </button>
            <button
              type="button"
              onClick={closeEditor}
              className="rounded border border-slate-300 px-2 py-1 text-xs"
            >
              {t("Diagram.edit.cancel")}
            </button>
          </div>
          {tool.isPending ? (
            <output className="m-0 block text-sm">{t("Diagram.edit.saving")}</output>
          ) : null}
          {tool.error ? (
            <p role="alert" className="m-0 text-sm">
              {tool.error.message}
            </p>
          ) : null}
        </form>
      ) : null}
      <details>
        <summary className="text-xs">{t("Diagram.source.label")}</summary>
        <pre className="m-0 overflow-auto whitespace-pre text-xs">
          <code>{source}</code>
        </pre>
      </details>
    </figure>
  );
}
