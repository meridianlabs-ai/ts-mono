import { FC } from "react";
import { useParams } from "react-router";

import type { SampleResponse, SeenSample } from "../../types/api-types";
import { callColumns, callId, useOpenCall } from "../calls/columns";
import { Detail, Figure, Instead, NotHeld, When } from "../list/Detail";
import { ListPage } from "../list/ListPage";
import { latestOfOwn } from "../list/tally";
import { formatCount } from "../overview/calls";
import marks from "../overview/Marks.module.css";
import { useSample } from "../server/polled";

import { sampleLabel, Unnamed } from "./RunName";
import { CallFigures } from "./SessionPage";
import { pageNumber } from "./sessions";
import { State } from "./State";

// Every call listed is the sample's, so the list doesn't say whose each is.
const COLUMNS = callColumns("left out");

const Gone: FC = () => <NotHeld title="Sample" what="sample" whats="samples" />;

const Calls: FC<{
  sample: SeenSample;
  data: SampleResponse;
  failing: boolean;
}> = ({ sample, data, failing }) => {
  const opens = useOpenCall(true);
  return (
    <ListPage
      id={`sample/${sample.number}/calls`}
      title="Calls of the sample"
      hint="This sample's finished calls across every attempt, newest first. Click a row to open the call."
      caption="Calls"
      order="newest first"
      className={marks.marks}
      rows={data.calls}
      columns={COLUMNS}
      rowId={callId}
      opens={opens}
      failing={failing}
      unread="Couldn't load the calls."
      none="The server no longer has this sample's calls. It keeps only the most recent calls."
      what="calls"
      one="call"
      tally={latestOfOwn(data.calls.length, sample.calls, "sample", "call")}
    />
  );
};

const Held: FC<{ number: number }> = ({ number }) => {
  const { data, failing } = useSample(number);
  if (data === undefined) {
    return failing ? (
      <Instead title="Sample">
        <p>Couldn&apos;t load the sample.</p>
      </Instead>
    ) : (
      <Instead title="Sample" busy>
        <p>Loading…</p>
      </Instead>
    );
  }
  const sample = data.sample;
  if (sample === null) return <Gone />;
  return (
    <Detail
      name={
        sample.sample_id === null ? (
          <>
            Sample <Unnamed what="id" />
          </>
        ) : (
          sampleLabel(sample)
        )
      }
      tip={sample.sample_id === null ? undefined : sampleLabel(sample)}
      kind={`Epoch ${formatCount(sample.epoch)}`}
      about={[
        `attempt ${formatCount(sample.attempt)}`,
        <When key="started" label="started" at={sample.first_call} />,
        <When key="last" label="last call" at={sample.last_call} />,
      ]}
      figures={
        <>
          <Figure label="State">
            <State sample={sample} />
          </Figure>
          <CallFigures of={sample} />
        </>
      }
    >
      <Calls sample={sample} data={data} failing={failing} />
    </Detail>
  );
};

/**
 * One sample's page: its name, what it is and what its calls came to, over
 * its calls that ended. A number the server holds no sample for, or an
 * address that is no number, says the sample is no longer available.
 */
export const SamplePage: FC = () => {
  const number = pageNumber(useParams().id);
  // Keyed, so one sample's rows, sort and filters are never shown as another's.
  return number === null ? <Gone /> : <Held key={number} number={number} />;
};
