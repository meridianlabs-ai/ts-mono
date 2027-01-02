import { FC } from "react";

import type { MessageEvent } from "@tsmono/inspect-common/types";
import { ChatView } from "@tsmono/inspect-components/chat";
import { formatDateTime } from "@tsmono/util";

import { EventPanel } from "./event/EventPanel";
import { eventTitle } from "./event/utils";
import { EventNode, type EventNodeContext } from "./types";

interface MessageEventViewProps {
  eventNode: EventNode<MessageEvent>;
  className?: string;
  context?: EventNodeContext;
}

export const MessageEventView: FC<MessageEventViewProps> = ({
  eventNode,
  className,
  context,
}) => {
  const event = eventNode.event;
  const messageLabels = context?.messageLabels;
  return (
    <EventPanel
      eventNodeId={eventNode.id}
      title={eventTitle(event)}
      className={className}
      subTitle={
        event.timestamp ? formatDateTime(new Date(event.timestamp)) : undefined
      }
      icon="message"
    >
      <ChatView
        id={`${eventNode.id}-message`}
        messages={[event.message]}
        labels={messageLabels ? { messageLabels } : { show: false }}
        // Collapsing would drop a tool message, since it's the only message here.
        tools={{ collapseToolMessages: false }}
      />
    </EventPanel>
  );
};
