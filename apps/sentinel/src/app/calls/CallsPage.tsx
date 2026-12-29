import { FC } from "react";

import { ListPage } from "../list/ListPage";
import marks from "../overview/Marks.module.css";
import { useEndedCalls } from "../server/polled";

import { callColumns, callId, useOpenCall } from "./columns";
import { heldTally } from "./ended";

const HINT =
  "The most recent model calls that have ended since the server started. The server lists a call once it ends. Click a row to open the call.";

const COLUMNS = callColumns("linked");

/** The Calls page: the agent model calls that ended latest, newest first. */
export const CallsPage: FC = () => {
  const { data, failing } = useEndedCalls();
  // The session's name is a link of its own, so the row is none.
  const opens = useOpenCall(false, "calls");
  return (
    <ListPage
      id="calls"
      title="Recent calls"
      hint={HINT}
      caption="Recent calls"
      order="newest first"
      className={marks.marks}
      rows={data?.calls}
      columns={COLUMNS}
      rowId={callId}
      opens={opens}
      failing={failing}
      unread="Couldn't load the recent calls."
      none="No calls have ended since the server started."
      what="calls"
      one="call"
      tally={data && heldTally(data.calls.length, data.total, data.capacity)}
    />
  );
};
