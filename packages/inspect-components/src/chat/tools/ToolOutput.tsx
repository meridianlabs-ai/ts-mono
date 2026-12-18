import clsx from "clsx";
import { FC, ReactNode, useContext, useId } from "react";

import type { Content, ContentData } from "@tsmono/inspect-common/types";
import {
  ANSIDisplay,
  ChunkedText,
  RequireMedia,
  usePlainText,
} from "@tsmono/react/components";
import {
  isAnsiOutput,
  isRenderableImageSource,
  parseJsonRecord,
  stripAnsi,
} from "@tsmono/util";

import { CappedText, kMaxInlineChars } from "../../content/cappedText";
import {
  DisplayModeContext,
  useDisplayMode,
  type DisplayModeContextType,
} from "../../content/DisplayModeContext";
import { MediaReference } from "../../media/MediaReference";
import { reasoningText } from "../contentText";
import { ContentDocumentView } from "../documents/ContentDocumentView";
import { JsonMessageContent } from "../JsonMessageContent";

import styles from "./ToolOutput.module.css";

interface ToolOutputProps {
  output: string | number | boolean | Exclude<Content, { type: "tool_use" }>[];
  className?: string | string[];
  onDownloadFile?: (filename: string, document: string) => void;
}

/**
 * Renders the ToolOutput component.
 */
export const ToolOutput: FC<ToolOutputProps> = ({
  output,
  className,
  onDownloadFile,
}) => {
  const scope = useId();
  const view = useContext(DisplayModeContext);
  if (!output) {
    return null;
  }

  const outputs: ReactNode[] = [];
  if (Array.isArray(output)) {
    output.forEach((out, idx) => {
      const key = `tool-output-${idx}`;
      const id = `${scope}-${key}`;
      if (out.type === "text") {
        outputs.push(<ToolTextOutput text={out.text} key={key} />);
      } else if (out.type === "document") {
        outputs.push(
          <ContentDocumentView
            id={id}
            document={out}
            key={key}
            onDownloadFile={onDownloadFile}
          />
        );
      } else if (out.type === "image") {
        if (isRenderableImageSource(out.image)) {
          outputs.push(
            <RequireMedia kind="image" key={key}>
              <img
                className={clsx(styles.toolImage)}
                src={out.image}
                alt="Tool output"
              />
            </RequireMedia>
          );
        } else {
          outputs.push(<MediaReference source={out.image} key={key} />);
        }
      } else if (out.type === "reasoning") {
        const shown = reasoningText(out);
        if (shown) {
          outputs.push(<ToolTextOutput text={shown.text} key={key} />);
        }
      } else if (out.type === "data") {
        outputs.push(
          view?.displayMode === "raw" ? (
            <ToolTextOutput text={rawToolData(view, out.data)} key={key} />
          ) : (
            <JsonMessageContent id={`${id}-json`} json={out.data} key={key} />
          )
        );
      }
    });
  } else {
    outputs.push(
      <ToolTextOutput text={String(output)} key={"tool-output-single"} />
    );
  }
  return <div className={clsx(styles.output, className)}>{outputs}</div>;
};

// Release serialized records when the reader leaves Raw, even if the pool stays cached.
const rawDataByView = new WeakMap<
  DisplayModeContextType,
  WeakMap<ContentData["data"], string>
>();

function rawToolData(
  view: DisplayModeContextType,
  data: ContentData["data"]
): string {
  let records = rawDataByView.get(view);
  if (!records) {
    records = new WeakMap();
    rawDataByView.set(view, records);
  }
  let text = records.get(data);
  if (text === undefined) {
    text = JSON.stringify(data);
    records.set(data, text);
  }
  return text;
}

interface ToolTextOutputProps {
  text: string;
}

/**
 * Renders the ToolTextOutput component.
 */
const ToolTextOutput: FC<ToolTextOutputProps> = ({ text }) => {
  const id = useId();
  const displayMode = useDisplayMode();
  const plain = usePlainText();

  if (displayMode === "rendered") {
    const obj = parseJsonRecord(text);
    if (obj) {
      return <JsonMessageContent id={`${id}-json`} json={obj} />;
    }
  }

  // It could have ANSI codes. Colors render only for the head, so only the
  // head is checked.
  const ansi =
    displayMode === "rendered" && isAnsiOutput(text.slice(0, kMaxInlineChars));

  // As the head shows it: trimmed, unless raw or untrusted.
  const trim = plain.trusted && displayMode !== "raw";
  const renderPlain = (shown: string) => (
    <pre className={clsx(styles.textOutput, "tool-output", plain.className)}>
      <code className={clsx("sourceCode", styles.textCode)}>
        <ChunkedText text={shown} />
      </code>
    </pre>
  );

  return (
    <CappedText
      text={text}
      // Escapes can start past the head, so trusted output is stripped
      // whenever it's rendered. Untrusted output keeps them, for `present` to
      // reveal. Only the start is trimmed: where the hidden text starts is
      // measured on the head's length.
      toPlainText={(all) => {
        const shown =
          displayMode === "rendered" && plain.trusted ? stripAnsi(all) : all;
        return trim ? shown.trimStart() : shown;
      }}
      render={(shown) =>
        ansi ? (
          <ANSIDisplay
            output={shown}
            style={{ fontSize: "clamp(0.4rem, 1.15vw, 0.9rem)" }}
          />
        ) : (
          renderPlain(trim ? shown.trim() : plain.present(shown))
        )
      }
      renderPlain={renderPlain}
    />
  );
};
