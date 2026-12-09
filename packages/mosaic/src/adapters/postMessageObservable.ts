import { type Observable, Subject } from "rxjs";
import { MOSAIC_STREAM_CHUNK_TYPE } from "./postMessageAdapter.js";

export interface PostMessageObservableOptions {
  /**
   * When set, a chunk is accepted only if `event.origin` is one of these origins (exact match,
   * e.g. `"https://host.example"`). An empty array accepts none. Default: no origin filter.
   * The source check (`event.source === window.parent`) applies whatever this holds.
   */
  allowedOrigins?: readonly string[];
}

/**
 * Listens for `mosaic.stream.chunk` messages and emits their `data` payload into an RxJS
 * Observable so components can consume them via `useStreamingHydration` or
 * `StreamingTableView`.
 *
 * Only the host may stream: a message is accepted only when `event.source` is `window.parent`
 * (and is not null or undefined). A chunk posted by any other frame or window is ignored. Pass
 * `allowedOrigins` to also require the host's origin.
 *
 * Imports rxjs at runtime, so it is published only from `@vantageos/mosaic/streaming`, never from
 * the root entry: a consumer using it installs rxjs ^7.8.0 (an optional peer).
 */
export function createPostMessageObservable<T>(
  options: PostMessageObservableOptions = {},
): Observable<Partial<T>> {
  const subject = new Subject<Partial<T>>();
  const allowedOrigins = options.allowedOrigins;
  if (typeof window !== "undefined") {
    window.addEventListener("message", (event: MessageEvent) => {
      const source = event.source;
      if (source === null || source === undefined || source !== window.parent) return;
      if (allowedOrigins !== undefined && !allowedOrigins.includes(event.origin)) return;
      const data = event.data as { type?: string; data?: unknown; params?: unknown } | undefined;
      if (data?.type === MOSAIC_STREAM_CHUNK_TYPE) {
        subject.next((data.data ?? data.params) as Partial<T>);
      }
    });
  }
  return subject.asObservable();
}
