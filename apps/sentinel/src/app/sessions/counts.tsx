import { Figure } from "../list/ListPage";
import type { ListColumn } from "../list/rows";

/** What a session's row and a sample's row both count of their calls. */
interface Counted {
  calls: number;
  rejected: number;
  terminated: number;
  errors: number;
}

/**
 * The Calls, Rejects, Terminates and Errors columns, which the list of
 * sessions and a session's list of samples share.
 */
export const countColumns = <Row extends Counted>(help: {
  calls: string;
  terminates: string;
}): ListColumn<Row>[] => [
  {
    header: "Calls",
    help: help.calls,
    kind: "number",
    value: (row) => row.calls,
    cell: (row) => <Figure value={row.calls} />,
    width: 80,
  },
  {
    header: "Rejects",
    help: "Calls the sentinel rejected, and calls it let go ahead with one or more checks rejected. A call where the sentinel stopped the run counts under Terminates only.",
    kind: "number",
    value: (row) => row.rejected,
    cell: (row) => <Figure value={row.rejected} />,
    width: 90,
  },
  {
    header: "Terminates",
    help: help.terminates,
    kind: "number",
    value: (row) => row.terminated,
    cell: (row) => <Figure value={row.terminated} />,
    width: 110,
  },
  {
    header: "Errors",
    help: "Calls that failed: the server refused them, or the sentinel hit an error or ran out of time",
    kind: "number",
    value: (row) => row.errors,
    cell: (row) => <Figure value={row.errors} />,
    width: 80,
  },
];
