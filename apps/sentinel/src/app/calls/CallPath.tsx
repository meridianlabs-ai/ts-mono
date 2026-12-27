import clsx from "clsx";
import { FC, useId } from "react";
import { Link } from "react-router";

import type { CallStep, MonitorScoreInfo } from "../../types/api-types";
import { ConfigCard } from "../configuration/ConfigCard";
import { protocolPath } from "../configuration/protocols";
import { formatCount, formatDuration, plural } from "../overview/calls";
import { formatScore } from "../overview/monitors";
import { Missing, StaleNote } from "../overview/OverviewTable";

import styles from "./CallPath.module.css";
import {
  callStages,
  Decision,
  DECISION_LABEL,
  decisionText,
  keptTally,
  share,
  STAGE_CAPTION,
  STAGE_TITLE,
  StageFacts,
  StageRow,
} from "./steps";

const SHAPE: Record<Decision, string | undefined> = {
  proceed: styles.proceed,
  modify: styles.modify,
  reject: styles.reject,
  terminate: styles.terminate,
  "no decision": styles.undecided,
  "not judged": styles.unjudged,
};

// A stage's mark: a shape for the strongest decision made there, so that
// the colour is never all that tells them apart. A reject and a terminate
// are the Calls chart's marks for them; a stage with nothing decided has a
// hollow grey ring.
const Node: FC<{ decision: Decision | null }> = ({ decision }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 20 20"
    width={20}
    height={20}
    className={clsx(
      styles.node,
      decision === null ? styles.nothing : SHAPE[decision]
    )}
  >
    {decision === "terminate" ? (
      <rect x={3.5} y={3.5} width={13} height={13} rx={2.5} />
    ) : decision === "modify" ? (
      <path d="M10,2.5 L17.5,10 L10,17.5 L2.5,10 Z" />
    ) : (
      <circle cx={10} cy={10} r={decision === "reject" ? 6.5 : 6} />
    )}
    {decision === "proceed" && (
      <path className={styles.tick} d="M7,10.2 L9.2,12.4 L13.2,7.8" />
    )}
  </svg>
);

// How long the step took to judge, with a bar against the call's longest
// where there is another step to compare it with.
const Time: FC<{ seconds: number | null; longest: number | null }> = ({
  seconds,
  longest,
}) =>
  seconds === null ? null : (
    <span className={styles.time}>
      <span className={styles.timeLabel}>Judging time</span>
      {longest !== null && (
        <span className={styles.track} aria-hidden="true">
          <span
            className={styles.fill}
            style={{ width: `${share(seconds, longest) * 100}%` }}
          />
        </span>
      )}
      <span className={styles.figure}>{formatDuration(seconds)}</span>
    </span>
  );

// Each monitor that reported on the step: its name, its score as a bar from
// 0 to 1, and the score.
const Scores: FC<{ monitors: readonly MonitorScoreInfo[] }> = ({ monitors }) =>
  monitors.length === 0 ? null : (
    <div className={styles.scores}>
      <p className={styles.label}>Monitor scores</p>
      <ul className={styles.monitors}>
        {monitors.map((monitor, i) => (
          <ScoreBar key={i} path={monitor.path} score={monitor.score} />
        ))}
      </ul>
    </div>
  );

/** A monitor's score as the path and the summary draw it: a bar from 0 to 1 and the score. */
export const ScoreBar: FC<{ path: string; score: number | null }> = ({
  path,
  score,
}) => (
  <li className={styles.monitor}>
    <span className={styles.monitorName} title={path}>
      {path}
    </span>
    {/* No bar for a monitor that gave no score, and an empty one for a
        score of zero or less. */}
    <span
      className={clsx(styles.track, score === null && styles.noTrack)}
      aria-hidden="true"
    >
      {score !== null && share(score, 1) > 0 && (
        <span
          className={styles.fill}
          style={{ width: `${share(score, 1) * 100}%` }}
        />
      )}
    </span>
    <span className={styles.figure}>
      {score === null ? <Missing /> : formatScore(score)}
    </span>
  </li>
);

/** The protocol a step or a call names, opening it on the Configuration page. */
export const ProtocolLink: FC<{ protocol: string }> = ({ protocol }) => (
  <Link
    className={styles.name}
    to={protocolPath(protocol)}
    title="Show this protocol on the Configuration page"
  >
    {protocol}
  </Link>
);

const REPLACED_TIP =
  "A later reply replaced this one, so this step doesn't count toward the call's outcome.";

const Block: FC<{
  step: CallStep;
  /** The step's number among its stage's, where the stage has several. */
  number: number | null;
  longest: number | null;
}> = ({ step, number, longest }) => {
  const decision = decisionText(step);
  return (
    <li
      className={clsx(
        styles.block,
        SHAPE[decision],
        step.replaced && styles.replaced
      )}
    >
      <div className={styles.head}>
        {number !== null && (
          <span className={styles.number}>{formatCount(number)}</span>
        )}
        <span className={styles.decision}>{DECISION_LABEL[decision]}</span>
        {step.replaced && (
          <span className={styles.replacedNote} title={REPLACED_TIP}>
            A later reply replaced this one
          </span>
        )}
        {step.decided_by !== null && (
          <span className={styles.by}>
            protocol <ProtocolLink protocol={step.decided_by} />
          </span>
        )}
        <Time seconds={step.judging_time} longest={longest} />
      </div>
      <Scores monitors={step.monitors} />
    </li>
  );
};

// One stage: its name, mark and caption at the left, and at the right its
// steps, or a sentence where it has none.
const StageSection: FC<{ row: StageRow; longest: number | null }> = ({
  row,
  longest,
}) => {
  const id = useId();
  const several = row.steps.length > 1;
  return (
    <section className={styles.stageRow} aria-labelledby={id}>
      <div className={styles.side}>
        <Node decision={row.strongest} />
        <div className={styles.sideText}>
          <div className={styles.titled}>
            <h4 id={id} className={styles.stage}>
              {STAGE_TITLE[row.stage]}
            </h4>
            {several && (
              <span
                className={styles.several}
                title={`${formatCount(row.steps.length)} steps`}
              >
                {formatCount(row.steps.length)}
              </span>
            )}
          </div>
          <p className={styles.caption}>{STAGE_CAPTION[row.stage]}</p>
        </div>
      </div>
      {row.empty !== null ? (
        <p className={styles.empty}>{row.empty}</p>
      ) : (
        <ol className={styles.blocks}>
          {row.steps.map((at, i) => (
            <Block
              key={at.order}
              step={at.step}
              number={several ? i + 1 : null}
              longest={longest}
            />
          ))}
        </ol>
      )}
    </section>
  );
};

// How many steps the card shows, at the right of its header.
const Count: FC<{ kept: number; begun: number }> = ({ kept, begun }) => {
  const tally = keptTally(kept, begun);
  return (
    <span className={styles.count} title={tally?.tip}>
      {tally?.text ?? plural(kept, "step")}
    </span>
  );
};

/**
 * A call's steps under the four stages, in the order the sentinel checks
 * them: for each step what it decided, which protocol decided, what each
 * monitor scored and how long judging took; and one sentence for a stage
 * with no steps.
 */
export const CallPath: FC<{
  steps: readonly CallStep[];
  /** How many steps the sentinel started, which can be more than are shown. */
  begun: number;
  /** How the call ended, and what the sentinel checks: what a stage with no steps is worded from. */
  facts: Omit<StageFacts, "cut">;
  /** What to say in place of the stages where the call has no steps. */
  none: string;
  /** The last update failed, and these steps are from before it. */
  failing: boolean;
}> = ({ steps, begun, facts, none, failing }) => {
  const { stages, longest } = callStages(steps, {
    ...facts,
    cut: begun > steps.length,
  });
  return (
    <ConfigCard
      title="Steps"
      heading="h3"
      className={styles.card}
      control={steps.length > 0 && <Count kept={steps.length} begun={begun} />}
    >
      <div className={clsx(styles.path, failing && styles.stale)}>
        {failing && steps.length > 0 && <StaleNote what="steps" />}
        {steps.length === 0 ? (
          <p className={styles.none}>{none}</p>
        ) : (
          <div className={styles.stages}>
            {stages.map((row) => (
              <StageSection key={row.stage} row={row} longest={longest} />
            ))}
          </div>
        )}
      </div>
    </ConfigCard>
  );
};
