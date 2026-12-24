import { FC } from "react";

import { ListPage } from "../list/ListPage";
import marks from "../overview/Marks.module.css";
import { useEndedCalls } from "../server/polled";

import { callColumns, callId } from "./columns";
import { heldNote } from "./ended";

const HINT =
  "The agent model calls that ended latest, since the server started. A call in progress is not listed until it ends.";

const COLUMNS = callColumns(true);

/** The Calls page: the agent model calls that ended latest, newest first. */
export const CallsPage: FC = () => {
  const { data, failing } = useEndedCalls();
  return (
    <ListPage
      title="Recent calls"
      hint={HINT}
      caption="Recent calls, newest first"
      className={marks.marks}
      rows={data?.calls}
      columns={COLUMNS}
      rowId={callId}
      failing={failing}
      unread="The recent calls could not be read."
      none="No call has ended since the server started."
      what="calls"
      note={data && heldNote(data.calls.length, data.total)}
    />
  );
};
