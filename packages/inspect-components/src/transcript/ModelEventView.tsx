import clsx from "clsx";
import { FC, ReactNode, useMemo, useRef, useState } from "react";

import type {
  ChatMessage,
  JsonValue,
  ModelCall,
  ModelEvent,
  ToolChoice,
  ToolInfo,
} from "@tsmono/inspect-common/types";
import { ChatView } from "@tsmono/inspect-components/chat";
import { MetaDataGrid } from "@tsmono/inspect-components/content";
import { ModelUsagePanel } from "@tsmono/inspect-components/usage";
import {
  ContentCode,
  CopyButton,
  ToolButton,
  useStickyScroll,
} from "@tsmono/react/components";
import { usePrismHighlight, useProperty } from "@tsmono/react/hooks";
import { Icon } from "@tsmono/react/icons";
import { formatTime } from "@tsmono/util";

import { GeneratingIndicator } from "../indicators/GeneratingIndicator";
import { isLivePlaceholderMessage } from "../indicators/livePlaceholder";

import { attemptDurationSec } from "./event/attemptDuration";
import { EventPanel } from "./event/EventPanel";
import { EventSection } from "./event/EventSection";
import { RetryChip } from "./event/RetryChip";
import { StopReasonBadge } from "./event/StopReasonBadge";
import { formatTiming, formatTitle, isCancelError } from "./event/utils";
import styles from "./ModelEventView.module.css";
import {
  inputPreview,
  pooledCall,
  pooledInput,
  type PooledItems,
} from "./modelInput";
import { recentInputMessages } from "./recentInputMessages";
import { retryAttemptKey } from "./timeline/retryGrouping";
import { EventNode, EventNodeContext, EventPanelCallbacks } from "./types";

interface ModelEventViewProps {
  eventNode: EventNode<ModelEvent>;
  className?: string;
  showToolCalls: boolean;
  context?: EventNodeContext;
  eventCallbacks?: EventPanelCallbacks;
  /** Shown above the summary's messages: the sentinel's checks of the call's input. */
  beforeSummary?: ReactNode;
  /** Shown below the summary's messages: the sentinel's checks of the call's output. */
  afterSummary?: ReactNode;
}

export const ModelEventView: FC<ModelEventViewProps> = ({
  eventNode,
  showToolCalls,
  className,
  context,
  eventCallbacks,
  beforeSummary,
  afterSummary,
}) => {
  const successEvent = eventNode.event;
  const attempts = context?.retryAttempts?.get(retryAttemptKey(successEvent));
  const successKey = retryAttemptKey(successEvent);

  const stateKey = (id: string) =>
    context?.transcriptKey ? JSON.stringify([context.transcriptKey, id]) : id;
  const [selectedAttemptKey, setSelectedAttemptKey] = useProperty<string>(
    stateKey(eventNode.id),
    "selectedAttempt",
    { defaultValue: successKey }
  );

  const selectedEvent =
    attempts?.find((a) => retryAttemptKey(a) === selectedAttemptKey) ??
    successEvent;
  const event = selectedEvent;
  const pageId = attempts
    ? `${eventNode.id}-${selectedAttemptKey}`
    : eventNode.id;
  const pageKey = stateKey(pageId);
  const call = event.call;
  // An operator/limit/system cancel stamps a sentinel on `error`, but it isn't
  // a genuine failure — surface it as "Cancelled", not a red "FAILED" error.
  const isCancelled = isCancelError(event.error);
  const isFailed = !!event.error && !isCancelled;

  const totalUsage = event.output.usage?.total_tokens;
  const callTime = event.output.time;

  const outputMessages = event.output.choices.map((choice) => choice.message);

  const entries: Record<string, unknown> = { ...event.config };
  delete entries["max_connections"];

  // Stop reason / refusal detail for the (primary) generated choice. `category`
  // and `explanation` are only present on a refusal/content-filter stop. Skip the
  // panel for a plain "stop" with no details — otherwise it shows on every call.
  const firstChoice = event.output.choices[0];
  const stopDetails = firstChoice?.stop_details;
  const showStopReason =
    !!firstChoice && (!!stopDetails || firstChoice.stop_reason !== "stop");

  const input = pooledInput(event);
  const preview = inputPreview(event, input);
  const requestItems = pooledCall(event);
  const userMessages = useMemo<ChatMessage[]>(() => {
    // When agent tool results have been filtered from input (shown on AgentCard
    // instead), the trailing assistant message is the previous model call's output
    // — just show it without crawling backward through system/user messages.
    const agentResultsFiltered = !!(event as Record<string, unknown>)
      .agentResultsFiltered;

    return recentInputMessages(preview, {
      agentResultsFiltered,
      hasToolEvents: context?.hasToolEvents,
      toolEventIds: context?.inputShownElsewhere
        ? undefined
        : context?.toolEventIds,
    });
  }, [
    event,
    preview,
    context?.hasToolEvents,
    context?.toolEventIds,
    context?.inputShownElsewhere,
  ]);

  const hasHiddenMessages =
    !input?.paged && preview.length > userMessages.length;
  const [showAllMessages, setShowAllMessages] = useState(false);

  const toolEventIds = context?.toolEventIds;
  // The output names a call by the model's id; a bridge's scaffold may name
  // it by the new id the bridge handed it over under.
  const toolProposalIds = context?.toolProposalIds ?? toolEventIds;
  const summaryMessages = useMemo(() => {
    // Filter the synthetic empty-assistant placeholder while the event is in
    // flight, or when it was cancelled (the interrupted generation produced no
    // real output) — otherwise the same predicate would drop legitimate
    // tool_use-only outputs, since isLivePlaceholderMessage treats those as
    // "no visible content".
    const outputs =
      event.pending || isCancelled
        ? outputMessages.filter((m) => !isLivePlaceholderMessage(m))
        : outputMessages;
    const inputs =
      showAllMessages && hasHiddenMessages ? preview : userMessages;
    if (!toolEventIds || !toolProposalIds) return [...inputs, ...outputs];
    return [
      ...inputs.map((m) => withoutToolCallsIn(m, toolEventIds)),
      ...outputs.map((m) => withoutToolCallsIn(m, toolProposalIds)),
    ];
  }, [
    showAllMessages,
    hasHiddenMessages,
    preview,
    event.pending,
    isCancelled,
    outputMessages,
    userMessages,
    toolEventIds,
    toolProposalIds,
  ]);

  // Folded under their calls, results the summary shows would vanish with calls it omits.
  const collapseSummaryToolMessages =
    context?.hasToolEvents !== false &&
    !userMessages.some((m) => m.role === "tool");

  const summaryLabels = useMemo(() => {
    const map = context?.messageLabels;
    if (!map) return { show: false } as const;
    return { messageLabels: map };
  }, [context?.messageLabels]);

  const panelTitle = event.role
    ? `Model Call (${event.role}): ${event.model}`
    : `Model Call: ${event.model}`;

  const titleString = isFailed
    ? `${panelTitle} · FAILED${formatFailureTime(event)}`
    : isCancelled
      ? `${panelTitle} · Cancelled${formatFailureTime(event)}`
      : formatTitle(panelTitle, totalUsage, callTime);

  const fallback = event.output.fallback;
  const fallbackBadge = fallback ? (
    <span className={styles.fallbackBadge}>
      · fallback → {fallback.fallback_model}
    </span>
  ) : undefined;

  const turnNav = context?.turnInfo
    ? {
        turnNumber: context.turnInfo.turnNumber,
        totalTurns: context.turnInfo.totalTurns,
        isAnchor: context.turnIsAnchor ?? true,
      }
    : undefined;

  const retryChip = attempts ? (
    <RetryChip
      attempts={attempts}
      selectedKey={selectedAttemptKey}
      onSelect={setSelectedAttemptKey}
      keyOf={retryAttemptKey}
    />
  ) : undefined;

  return (
    <EventPanel
      eventNodeId={eventNode.id}
      className={className}
      title={titleString}
      subTitle={
        event.timestamp
          ? formatTiming(event.timestamp, event.working_start)
          : undefined
      }
      icon="model"
      turnNav={turnNav}
      headerExtra={
        fallbackBadge || retryChip ? (
          <>
            {fallbackBadge}
            {retryChip}
          </>
        ) : undefined
      }
      eventCallbacks={eventCallbacks}
      collapsibleContent
    >
      <div data-name="Summary" className={styles.container}>
        {beforeSummary ? (
          <div className={styles.beforeSummary}>{beforeSummary}</div>
        ) : null}
        {context?.inlineExpansionUX &&
          hasHiddenMessages &&
          !showAllMessages && (
            <div className={clsx("text-size-small", styles.showAllLink)}>
              <button
                type="button"
                onClick={() => {
                  setShowAllMessages(true);
                }}
              >
                <Icon name="chevronUp" className={styles.showAllIcon} />
                Show all messages
              </button>
            </div>
          )}
        <ChatView
          id={`${eventNode.id}-model-output`}
          messages={summaryMessages}
          tools={{
            callStyle:
              context?.toolEventIds || showToolCalls ? "complete" : "omit",
            collapseToolMessages: collapseSummaryToolMessages,
          }}
          labels={summaryLabels}
        />
        {isCancelled ? (
          <div className={styles.cancelled}>
            <Icon name="cancel" />
            <span>{event.error}</span>
          </div>
        ) : event.error ? (
          <EventSection title="Error">
            <div className={styles.error}>{event.error}</div>
          </EventSection>
        ) : event.pending ? (
          <div className={clsx(styles.progress)}>
            <GeneratingIndicator />
          </div>
        ) : undefined}
        {afterSummary ? (
          <div className={styles.afterSummary}>{afterSummary}</div>
        ) : null}
      </div>
      <div data-name="Info" className={styles.container}>
        <div className={styles.all}>
          {event.output.usage ? (
            <ModelUsagePanel
              usage={event.output.usage}
              timing={{
                timestamp: event.timestamp,
                completed: event.completed,
                working_time: event.working_time,
              }}
            />
          ) : undefined}

          {showStopReason && (
            <StopReasonBadge
              reason={firstChoice.stop_reason}
              details={stopDetails}
            />
          )}

          {Object.keys(entries).length > 0 && (
            <EventSection
              title="Configuration"
              className={clsx(styles.tableSelection, styles.config)}
            >
              <MetaDataGrid entries={entries} options={{ plain: true }} />
            </EventSection>
          )}

          <ProviderIds event={event} />
        </div>
      </div>

      <div data-name="Messages" className={styles.container}>
        <InputPages id={pageKey} items={input} label="Messages">
          {(messages, offset, last) => (
            <ChatView
              id={`${pageId}-model-input-full${offset ? `-${offset}` : ""}`}
              messages={[
                ...(messages ?? event.input),
                ...(last ? outputMessages : []),
              ]}
              tools={{
                // A tool result can start a page without its call.
                collapseToolMessages:
                  context?.hasToolEvents !== false && !input?.paged,
              }}
              labels={{ show: false }}
            />
          )}
        </InputPages>
      </div>

      {event.tools.length > 1 && (
        <div data-name="Tools" className={styles.container}>
          <ToolsConfig tools={event.tools} toolChoice={event.tool_choice} />
        </div>
      )}

      {call && (
        <APIView
          key={pageKey}
          id={pageKey}
          data-name="API"
          call={call}
          requestItems={requestItems}
          className={styles.container}
        />
      )}
    </EventPanel>
  );
};

const pageSize = 50;

function InputPages<T>({
  id,
  items,
  label,
  children,
}: {
  id: string;
  items?: PooledItems<T>;
  label: "Messages" | "Request items";
  children: (page: T[] | undefined, offset: number, last: boolean) => ReactNode;
}) {
  const [savedOffset, setOffset] = useProperty<number>(
    id,
    label === "Messages" ? "messagesOffset" : "requestOffset",
    { defaultValue: 0 }
  );
  const pageStart = useRef<HTMLDivElement>(null);
  const previous = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const { stickyTop } = useStickyScroll();
  if (!items) return children(undefined, 0, true);
  if (!items.paged) return children(items.slice(0, items.length), 0, true);

  const lastOffset = Math.floor((items.length - 1) / pageSize) * pageSize;
  const offset = Math.min(savedOffset, lastOffset);
  const end = Math.min(items.length, offset + pageSize);
  const last = end === items.length;
  const range = `${label} ${offset + 1}–${end} of ${items.length}`;

  const changePage = (target: number) => {
    setOffset(target);
    requestAnimationFrame(() => {
      const [preferred, fallback] =
        target > offset ? [next, previous] : [previous, next];
      const button = preferred.current?.disabled ? fallback : preferred;
      button.current?.focus({ preventScroll: true });
      pageStart.current?.scrollIntoView({ block: "start" });
    });
  };

  // Leave room for the sticky model header below the transcript toolbar.
  const pager = (top: boolean) => (
    <div
      role="group"
      aria-label={range}
      ref={top ? pageStart : undefined}
      className={clsx("text-size-small", styles.showAllLink)}
      style={{ scrollMarginTop: `calc(${stickyTop}px + 3em)` }}
    >
      <ToolButton
        ref={top ? previous : undefined}
        icon="previous"
        aria-label="Previous page"
        disabled={offset === 0}
        onClick={() => changePage(offset - pageSize)}
      />
      <span aria-live={top ? "polite" : undefined}>{range}</span>
      <ToolButton
        ref={top ? next : undefined}
        icon="next"
        aria-label="Next page"
        disabled={last}
        onClick={() => changePage(end)}
      />
    </div>
  );

  return (
    <>
      {pager(true)}
      {children(items.slice(offset, pageSize), offset, last)}
      {pager(false)}
    </>
  );
}

const ProviderIds: FC<{ event: ModelEvent }> = ({ event }) => {
  const responseId = event.output.response_id;
  const requestIds = event.request_ids ?? [];
  if (!responseId && requestIds.length === 0) {
    return null;
  }

  return (
    <EventSection
      title="Provider IDs"
      className={clsx(styles.tableSelection, styles.config)}
    >
      <div className={clsx(styles.providerIds, "text-size-small")}>
        {responseId ? (
          <ProviderIdRow label="response" id={responseId} />
        ) : undefined}
        {requestIds.map((requestId, index) => (
          <ProviderIdRow
            key={`${requestId.header}-${requestId.id}-${index}`}
            label={requestId.header}
            id={requestId.id}
            status={requestId.status}
          />
        ))}
      </div>
    </EventSection>
  );
};

interface ProviderIdRowProps {
  label: string;
  id: string;
  status?: number;
}

const ProviderIdRow: FC<ProviderIdRowProps> = ({ label, id, status }) => (
  <div className={styles.providerIdRow}>
    <div className={styles.providerIdLabel}>{label}</div>
    <div className={styles.providerIdValue}>{id}</div>
    <div
      className={clsx(
        styles.providerIdStatus,
        status !== undefined && status >= 400 && styles.providerIdFailed
      )}
    >
      {status}
    </div>
    <CopyButton value={id} ariaLabel={`Copy ${label}`} />
  </div>
);

function formatFailureTime(event: ModelEvent): string {
  const sec = attemptDurationSec(event);
  return sec != null ? ` · ${formatTime(sec)}` : "";
}

interface APIViewProps {
  call: ModelCall;
  className?: string;
  requestItems?: PooledItems<JsonValue>;
}

const maxCopyItems = 100_000;
const maxRequestBytes = 16 * 1024 * 1024;

// A single item or request field can contain many copies of one attachment.
// Stop a probe early using a lower bound. JSON.stringify handles escaping,
// punctuation and layout. Measure UTF-8 once on the final text.
function requestLength(value: JsonValue, indent: 0 | 2): number {
  let remaining = maxRequestBytes;
  const levels = indent ? new WeakMap<object, number>() : undefined;

  function guard(this: object, key: string, item: JsonValue) {
    const spaces = levels?.get(this) ?? 0;
    if (item !== null && typeof item === "object") {
      levels?.set(item, spaces + indent);
    }
    remaining -= spaces + (Array.isArray(this) ? 0 : key.length);
    if (typeof item === "string") {
      remaining -= item.length + 2;
    } else if (typeof item === "number" && Number.isFinite(item)) {
      remaining -= String(item).length;
    } else {
      remaining--;
    }
    if (remaining < 0) throw new RangeError("Request too large");
    return item;
  }
  return JSON.stringify(value, guard, indent).length;
}

function serializeRequest(
  call: ModelCall,
  items: JsonValue[],
  indent: 0 | 2
): string | undefined {
  const key = call.call_key ?? "messages";
  // Measure the request with a zero as the placeholder for each entry. Wrap each
  // distinct item at the same depth so its indentation matches the request.
  const placeholders = Array<number>(items.length).fill(0);
  const baseline = JSON.stringify({ "": [0] }, undefined, indent).length;
  const costs = new Map<JsonValue, number>();
  try {
    let left =
      maxRequestBytes -
      requestLength({ ...call.request, [key]: placeholders }, indent);
    if (left < 0) return undefined;
    for (const item of items) {
      let cost = costs.get(item);
      if (cost === undefined) {
        cost = requestLength({ "": [item] }, indent) - baseline;
        costs.set(item, cost);
      }
      left -= cost;
      if (left < 0) return undefined;
    }
    const text = JSON.stringify(
      { ...call.request, [key]: items },
      undefined,
      indent
    );
    return new TextEncoder().encode(text).byteLength <= maxRequestBytes
      ? text
      : undefined;
  } catch (error) {
    // A deeply nested value can also exceed the engine's stack limit.
    if (error instanceof RangeError) return undefined;
    throw error;
  }
}

export const APIView: FC<APIViewProps & { id: string }> = ({
  id,
  call,
  className,
  requestItems,
}) => {
  const responseCode = useMemo(() => {
    // JSON.stringify(undefined) is undefined despite the lib typing it string.
    return call.response === undefined
      ? ""
      : JSON.stringify(call.response, undefined, 2);
  }, [call.response]);

  return (
    <div className={clsx(className)}>
      <InputPages id={id} items={requestItems} label="Request items">
        {(page, offset) => (
          <APIRequest
            call={call}
            page={page}
            offset={offset}
            requestItems={requestItems}
          />
        )}
      </InputPages>
      <EventSection title="Response" copyContent={responseCode}>
        <APICodeCell sourceCode={responseCode} />
      </EventSection>
    </div>
  );
};

const APIRequest: FC<APIViewProps & { page?: JsonValue[]; offset: number }> = ({
  call,
  page,
  offset,
  requestItems,
}) => {
  const requestCode = page
    ? serializeRequest(call, page, 2)
    : JSON.stringify(call.request, undefined, 2);

  const [overByteLimit, setOverByteLimit] = useState(false);
  const tooLarge = overByteLimit || (requestItems?.length ?? 0) > maxCopyItems;
  const copyRequest = () => {
    if (!requestItems || (!requestItems.paged && requestCode !== undefined))
      return requestCode;
    const text = serializeRequest(call, Array.from(requestItems), 0);
    if (text === undefined) setOverByteLimit(true);
    return text;
  };

  return (
    <EventSection
      title="Request"
      copyContent={tooLarge ? undefined : copyRequest}
    >
      {tooLarge && (
        <div role="status">The full request is too large to copy.</div>
      )}
      {requestCode === undefined ? (
        <div role="status">The request preview is too large to display.</div>
      ) : (
        <APICodeCell key={offset} sourceCode={requestCode} />
      )}
    </EventSection>
  );
};

interface APICodeCellProps {
  id?: string;
  sourceCode: string;
}

export const APICodeCell: FC<APICodeCellProps> = ({ id, sourceCode }) => {
  const sourceCodeRef = useRef<HTMLDivElement | null>(null);
  usePrismHighlight(sourceCodeRef, sourceCode.length);

  if (!sourceCode) {
    return null;
  }

  return (
    <div ref={sourceCodeRef} className={clsx("model-call")}>
      <pre className={clsx(styles.codePre)}>
        <ContentCode
          id={id}
          className={clsx("language-json", styles.code, "text-size-small")}
          text={sourceCode}
        />
      </pre>
    </div>
  );
};

interface ToolConfigProps {
  tools: ToolInfo[];
  toolChoice: ToolChoice;
}

const ToolsConfig: FC<ToolConfigProps> = ({ tools, toolChoice }) => {
  const toolEntries = useMemo<Record<string, unknown>>(() => {
    const entries: Record<string, unknown> = {};
    tools.forEach((tool, idx) => {
      // Disambiguate the rare case of two tools sharing a name (keys must be unique).
      const key =
        entries[tool.name] === undefined ? tool.name : `${tool.name} (${idx})`;
      entries[key] = tool.description;
    });
    return entries;
  }, [tools]);

  return (
    <>
      <MetaDataGrid
        entries={toolEntries}
        options={{ plain: true }}
        className={styles.toolConfig}
      />
      <div className={clsx(styles.toolChoice, "text-size-small")}>
        <div className={clsx("text-style-label", "text-style-secondary")}>
          Tool Choice
        </div>
        <div>
          <ToolChoiceView toolChoice={toolChoice} />
        </div>
      </div>
    </>
  );
};

interface ToolChoiceViewProps {
  toolChoice: ToolChoice;
}

const ToolChoiceView: FC<ToolChoiceViewProps> = ({ toolChoice }) => {
  if (typeof toolChoice === "string") {
    return toolChoice;
  } else {
    return <code>`${toolChoice.name}()`</code>;
  }
};

// A bridged agent's own calls have no tool event, so they stay inline.
const withoutToolCallsIn = (
  message: ChatMessage,
  toolEventIds: ReadonlySet<string>
): ChatMessage => {
  if (message.role !== "assistant" || !message.tool_calls?.length) {
    return message;
  }
  const toolCalls = message.tool_calls.filter(
    (call) => !toolEventIds.has(call.id)
  );
  return toolCalls.length === message.tool_calls.length
    ? message
    : { ...message, tool_calls: toolCalls };
};
