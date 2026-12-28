// Gate 2 — with rxjs installed, an rxjs Observable is still accepted where the package takes a
// stream, its row type still flows to the callbacks, and a stream of something else is refused.
import { StreamingTableView, useStreamingHydration } from "@vantageos/mosaic";
import { type Observable, of } from "rxjs";

type Row = { id: string; amount: number };
declare const rows$: Observable<Partial<Row>[]>;

export function Table() {
  return (
    <StreamingTableView<Row>
      rows$={rows$}
      columns={[{ key: "id", header: "Id" }]}
      ariaLabel="Rows"
      onRowClick={(row) => row.amount.toFixed(2)}
    />
  );
}

export function Merged() {
  const state = useStreamingHydration<Row>(of({ id: "a" }, { amount: 1 }));
  return <p>{state.amount?.toFixed(2)}</p>;
}

// @ts-expect-error a stream of numbers is not a stream of row chunks
export const wrong = <StreamingTableView<Row> rows$={of(1)} columns={[]} ariaLabel="Rows" />;
