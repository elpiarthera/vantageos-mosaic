// @vitest-environment node
/**
 * `createPostMessageObservable` accepts a `mosaic.stream.chunk` message only from the host:
 * the window's parent (`event.source === window.parent`). Any other frame or window posting the
 * same message type is ignored. With `allowedOrigins`, a message from the parent whose origin is
 * not listed is ignored as well. Each refusal is paired with a positive control (the same message
 * from the parent, or from a listed origin, IS emitted), so an empty result cannot pass for a
 * filter that drops everything.
 *
 * Node environment, `window` stubbed as a plain EventTarget (as in src/streaming/entry.test.ts).
 * Events are plain `Event`s carrying `data`, `source` and `origin`, so the test controls `source`
 * without depending on a MessageEvent implementation's validation of it.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { MOSAIC_STREAM_CHUNK_TYPE } from "./postMessageAdapter.js";
import { createPostMessageObservable } from "./postMessageObservable.js";

type FakeWindow = EventTarget & { parent: unknown };

function stubWindow(): { win: FakeWindow; parent: object } {
  const parent = { name: "host" };
  const win = Object.assign(new EventTarget(), { parent }) as FakeWindow;
  vi.stubGlobal("window", win);
  return { win, parent };
}

function post(win: EventTarget, data: unknown, source: unknown, origin = "https://host.example") {
  const ev = new Event("message");
  Object.defineProperty(ev, "data", { value: data });
  Object.defineProperty(ev, "source", { value: source });
  Object.defineProperty(ev, "origin", { value: origin });
  win.dispatchEvent(ev);
}

function chunk(payload: unknown) {
  return { type: MOSAIC_STREAM_CHUNK_TYPE, data: payload };
}

describe("createPostMessageObservable — source check", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("emits a chunk posted by window.parent (positive control)", () => {
    const { win, parent } = stubWindow();
    const got: unknown[] = [];
    const sub = createPostMessageObservable().subscribe((v) => got.push(v));
    post(win, chunk({ a: 1 }), parent);
    sub.unsubscribe();
    expect(got).toEqual([{ a: 1 }]);
  });

  it("ignores a chunk posted by any other window or frame", () => {
    const { win, parent } = stubWindow();
    const got: unknown[] = [];
    const sub = createPostMessageObservable().subscribe((v) => got.push(v));
    post(win, chunk({ injected: 1 }), { name: "sibling-frame" });
    post(win, chunk({ injected: 2 }), win);
    post(win, chunk({ injected: 3 }), null);
    post(win, chunk({ injected: 4 }), undefined);
    post(win, chunk({ ok: true }), parent);
    sub.unsubscribe();
    expect(got).toEqual([{ ok: true }]);
  });

  it("ignores a chunk with no source even when window.parent is unset", () => {
    const win = Object.assign(new EventTarget(), { parent: undefined }) as FakeWindow;
    vi.stubGlobal("window", win);
    const got: unknown[] = [];
    const sub = createPostMessageObservable().subscribe((v) => got.push(v));
    post(win, chunk({ injected: 1 }), undefined);
    sub.unsubscribe();
    expect(got).toEqual([]);
  });

  it("the no-argument call keeps no origin filter: a parent chunk from any origin is emitted", () => {
    const { win, parent } = stubWindow();
    const got: unknown[] = [];
    const sub = createPostMessageObservable().subscribe((v) => got.push(v));
    post(win, chunk({ a: 1 }), parent, "https://one.example");
    post(win, chunk({ b: 2 }), parent, "https://two.example");
    sub.unsubscribe();
    expect(got).toEqual([{ a: 1 }, { b: 2 }]);
  });

  it("with allowedOrigins, ignores a parent chunk from an origin not listed and emits a listed one", () => {
    const { win, parent } = stubWindow();
    const got: unknown[] = [];
    const sub = createPostMessageObservable({
      allowedOrigins: ["https://host.example"],
    }).subscribe((v) => got.push(v));
    post(win, chunk({ injected: 1 }), parent, "https://evil.example");
    post(win, chunk({ ok: 1 }), parent, "https://host.example");
    sub.unsubscribe();
    expect(got).toEqual([{ ok: 1 }]);
  });

  it("with allowedOrigins, the match is exact: an origin extending, prefixing, or differing in port or scheme is ignored", () => {
    // Security contract: an allowed `https://host.example` must not admit
    // `https://host.example.evil.com` (a prefix or substring match would), nor a strict prefix
    // of it (a reversed prefix match would), nor the same host on another port or scheme.
    const { win, parent } = stubWindow();
    const got: unknown[] = [];
    const sub = createPostMessageObservable({
      allowedOrigins: ["https://host.example"],
    }).subscribe((v) => got.push(v));
    post(win, chunk({ injected: "extends" }), parent, "https://host.example.evil.com");
    post(win, chunk({ injected: "prefix" }), parent, "https://host.exampl");
    post(win, chunk({ injected: "port" }), parent, "https://host.example:8443");
    post(win, chunk({ injected: "scheme" }), parent, "http://host.example");
    post(win, chunk({ ok: "exact" }), parent, "https://host.example");
    sub.unsubscribe();
    expect(got).toEqual([{ ok: "exact" }]);
  });

  it("an empty allowedOrigins accepts no origin at all", () => {
    // `[]` read as "no filter" would open the stream to every origin. The unfiltered stream on the
    // same window is the positive control: the messages did arrive.
    const { win, parent } = stubWindow();
    const got: unknown[] = [];
    const unfiltered: unknown[] = [];
    const sub = createPostMessageObservable({ allowedOrigins: [] }).subscribe((v) => got.push(v));
    sub.add(createPostMessageObservable().subscribe((v) => unfiltered.push(v)));
    const origins = ["https://host.example", "http://localhost:3000", "null", ""];
    for (const origin of origins) post(win, chunk({ origin }), parent, origin);
    sub.unsubscribe();
    expect(unfiltered).toEqual(origins.map((origin) => ({ origin })));
    expect(got).toEqual([]);
  });

  it("with allowedOrigins, a listed origin from a non-parent source is still ignored", () => {
    const { win, parent } = stubWindow();
    const got: unknown[] = [];
    const sub = createPostMessageObservable({
      allowedOrigins: ["https://host.example"],
    }).subscribe((v) => got.push(v));
    post(win, chunk({ injected: 1 }), { name: "sibling-frame" }, "https://host.example");
    post(win, chunk({ ok: 1 }), parent, "https://host.example");
    sub.unsubscribe();
    expect(got).toEqual([{ ok: 1 }]);
  });
});
