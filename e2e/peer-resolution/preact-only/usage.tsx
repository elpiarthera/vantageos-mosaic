// Gate 2 — a Preact consumer renders the package's components as Preact components, with their
// props checked: before, the declarations named React and every component was `any`.
import { StatusBadge, StreamingTableView, TableView } from "@vantageos/mosaic/preact";
import type { ComponentChildren } from "preact";

type Row = { id: string; amount: number };

export function Table() {
  return (
    <TableView<Row>
      rows={[{ id: "a", amount: 1 }]}
      columns={[{ key: "id", header: "Id" }]}
      ariaLabel="Rows"
      onRowClick={(row) => row.amount.toFixed(2)}
    />
  );
}

export const rendered: ComponentChildren = <Table />;
export const stream = (
  <StreamingTableView<Row>
    rows$={{ subscribe: () => ({ unsubscribe() {} }) }}
    columns={[]}
    ariaLabel="Rows"
  />
);

// @ts-expect-error the accessible name is required
export const wrongTable = <TableView<Row> rows={[]} columns={[]} />;
// @ts-expect-error not a prop of this component
export const wrongBadge = <StatusBadge nope={1} />;
