/**
 * A stream of values, described by the one method the package calls on it. Every rxjs
 * `Observable` fits, so the root entry's types never name rxjs, an optional peer: a consumer
 * without it still type-checks with `skipLibCheck: false`.
 */
export interface StreamSource<T> {
  subscribe(next: (value: T) => void): { unsubscribe(): void };
}
