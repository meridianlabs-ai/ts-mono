import { FC } from "react";
import { Link } from "react-router";

import type { CallStep, EndedCall } from "../../types/api-types";
import { ConfigCard } from "../configuration/ConfigCard";
import { Row, Rows } from "../configuration/Rows";
import { Name, Time, timeTip } from "../list/ListPage";
import { formatCount } from "../overview/calls";
import { Mark } from "../overview/CallsChart";
import marked from "../overview/Marked.module.css";
import { Breakable } from "../overview/OverviewTable";
import { SessionOf, Unnamed } from "../sessions/RunName";
import { samplePath, sessionPath } from "../sessions/sessions";

import { ProtocolLink, ScoreBar } from "./CallPath";
import styles from "./CallSummary.module.css";
import { failureText, outcomeText, reasonShown, stageText } from "./ended";
import { decisionCounts, keptNote, topScores } from "./steps";

// The call's session, opening its page where the server still has it.
const Session: FC<{ call: EndedCall }> = ({ call }) =>
  call.session_number === null ? (
    <SessionOf named={call} />
  ) : (
    <Link to={sessionPath(call.session_number)}>
      <SessionOf named={call} />
    </Link>
  );

// The call's sample by its id, opening the sample's page.
const Sample: FC<{ call: EndedCall }> = ({ call }) => {
  const id =
    call.sample_id === null ? (
      <Unnamed what="id" />
    ) : (
      <Breakable text={call.sample_id} />
    );
  return call.sample_number === null ? (
    id
  ) : (
    <Link to={samplePath(call.sample_number)}>{id}</Link>
  );
};

/**
 * What is known of a call, beside its steps: whose it was, when it ended,
 * what stopped it, its steps counted by decision, and each monitor's
 * highest score. A row with nothing to say is left out. The judging time is
 * in the title block alone.
 */
export const CallSummary: FC<{
  call: EndedCall;
  steps: readonly CallStep[];
  /** How many steps the sentinel started, which can be more than the server kept. */
  begun: number;
}> = ({ call, steps, begun }) => {
  const ended = Date.parse(call.ended);
  const reason = reasonShown(call);
  const failure = failureText(call);
  const stopped = stageText(call.stopped_at);
  // The stage of the last step the sentinel started, which can be a step
  // past those the server kept, so the steps shown may not include it.
  const reached = stageText(call.stage);
  const counted = decisionCounts(steps);
  const scores = topScores(steps);
  const kept = keptNote(steps, begun);
  return (
    <ConfigCard title="Summary" heading="h3" className={styles.card}>
      {failure !== null && (
        <p role="note" className={styles.failure}>
          {failure}
        </p>
      )}
      <Rows className={styles.rows}>
        {call.named_by === "eval" ? (
          <>
            <Row label="Task">
              <span className={styles.mono}>
                <Session call={call} />
              </span>
            </Row>
            <Row label="Sample">
              <span className={styles.mono}>
                <Sample call={call} />
              </span>
            </Row>
            {call.epoch !== null && (
              <Row label="Epoch">{formatCount(call.epoch)}</Row>
            )}
            {call.attempt !== null && (
              <Row label="Attempt">{formatCount(call.attempt)}</Row>
            )}
          </>
        ) : (
          call.named_by !== null && (
            <Row label="Session">
              <span className={styles.mono}>
                <Session call={call} />
              </span>
            </Row>
          )
        )}
        {call.call_id !== null && (
          <Row label="Call id">
            <Name>{call.call_id}</Name>
          </Row>
        )}
        <Row label="Ended">
          <span title={timeTip(ended)}>
            <Time at={ended} />
          </span>
        </Row>
        <Row label="Outcome">
          {call.mark !== null && (
            <svg
              aria-hidden="true"
              width={10}
              height={10}
              className={marked.key}
            >
              <Mark series={call.mark} cx={5} cy={5} />
            </svg>
          )}
          {outcomeText(call)}
        </Row>
        {reason !== null && (
          <Row label="Reason">
            <span className={call.failure ? marked.failed : undefined}>
              {reason}
            </span>
          </Row>
        )}
        {stopped !== null && (
          <Row
            label={call.outcome === "terminate" ? "Stopped at" : "Rejected at"}
          >
            {stopped}
          </Row>
        )}
        {stopped === null && reached !== null && (
          <Row label="Last stage">{reached}</Row>
        )}
        {call.decided_by !== null && (
          <Row label="Protocol">
            <ProtocolLink protocol={call.decided_by} />
          </Row>
        )}
        {counted !== null && <Row label="Checks">{counted}</Row>}
        {scores.length > 0 && (
          <Row label="Highest monitor scores" stacked>
            <ul className={styles.scores} aria-label="Highest monitor scores">
              {scores.map((monitor) => (
                <ScoreBar
                  key={monitor.path}
                  path={monitor.path}
                  score={monitor.score}
                />
              ))}
            </ul>
          </Row>
        )}
      </Rows>
      {kept !== null && <p className={styles.kept}>{kept}</p>}
    </ConfigCard>
  );
};
