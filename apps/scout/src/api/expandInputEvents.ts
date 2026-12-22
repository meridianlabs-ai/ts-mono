import {
  normalizeChatMessages,
  normalizeEvent,
  normalizeEvents,
} from "@tsmono/inspect-common/normalize";
import { isRecord } from "@tsmono/util";

import type { ScannerInput, ScannerInputResponse } from "../types/api-types";

import { resolveAttachments } from "./attachmentsHelpers";
import { normalizeTranscript, type WireTranscript } from "./normalize";

/** The same pool serves every model call, including repeated history ranges. */
export function normalizeScannerInput(row: ScannerInputResponse): ScannerInput {
  const { input_type, input, input_data } = row;
  let rawInput: unknown = input;
  let eventsData: ScannerInput["eventsData"];
  if (input_data) {
    const messages = normalizeChatMessages(input_data.messages);
    const pools = {
      messages,
      calls: Array.isArray(input_data.calls) ? input_data.calls : [],
    };
    if (
      Array.isArray(input_data.messages) &&
      messages.length !== input_data.messages.length
    ) {
      // A dropped pool entry shifts both endpoints of every later range.
      const offsets = [0];
      let count = 0;
      for (const raw of input_data.messages) {
        count += normalizeChatMessages([raw]).length;
        offsets.push(count);
      }
      rawInput = reindexMessages(input, offsets);
    }
    eventsData = withAttachmentsResolved(pools, input_data);
  }
  return {
    input_type,
    input: expandInputEvents(rawInput, input_type, input_data),
    ...(eventsData && { eventsData }),
  };
}

function reindexMessages(input: unknown, offsets: number[]): unknown {
  if (Array.isArray(input))
    return input.map((item: unknown) => reindexMessages(item, offsets));
  if (!isRecord(input)) return input;
  if (Array.isArray(input.events)) {
    return { ...input, events: reindexMessages(input.events, offsets) };
  }
  if (input.event !== "model" || !Array.isArray(input.input_refs)) return input;
  const refs = input.input_refs.map((range: unknown) =>
    Array.isArray(range)
      ? range.map((i: unknown) =>
          typeof i === "number" && Number.isSafeInteger(i)
            ? i < 0
              ? (offsets.at(i - 1) ?? 0)
              : (offsets[i] ?? i)
            : i
        )
      : range
  );
  return { ...input, input_refs: refs };
}

function withAttachmentsResolved<T>(
  value: T,
  inputData: ScannerInputResponse["input_data"]
): T {
  const attachments = inputAttachments(inputData);
  return attachments && Object.keys(attachments).length > 0
    ? resolveAttachments(value, attachments)
    : value;
}

/**
 * Normalize scan inputs without materializing pooled message or call ranges.
 *
 * `input` is raw wire data — scans written by older inspect_scout versions
 * carry shapes the generated types no longer admit — so it arrives as
 * `unknown` and leaves normalized (#555).
 */
export function expandInputEvents(
  input: unknown,
  inputType: ScannerInputResponse["input_type"],
  inputData: ScannerInputResponse["input_data"]
): ScannerInputResponse["input"] {
  // Preserve missing reference inputs even for list types, whose normalizers
  // would otherwise turn null into an empty list and hide the notice.
  if (input == null) return input;

  return withAttachmentsResolved(normalizeInput(input, inputType), inputData);
}

function normalizeInput(
  input: unknown,
  inputType: ScannerInputResponse["input_type"]
): ScannerInputResponse["input"] {
  // Boundary normalization (#555) applies with or without input_data: old
  // scans predate the input_data column entirely, and their transcripts are
  // exactly the ones that omit required-with-default fields (a missing or
  // malformed `events`/`messages` list is repaired to an empty one).
  if (inputType === "transcript") {
    if (isWireTranscript(input)) {
      return normalizeTranscript(input);
    }
    return asInput(input);
  }

  if (inputType === "events") {
    return normalizeEvents(input);
  }

  if (inputType === "event") {
    return normalizeEvent(input) ?? asInput(input);
  }

  if (inputType === "messages") {
    return normalizeChatMessages(input);
  }

  if (inputType === "message") {
    const [message] = normalizeChatMessages([input]);
    return message ?? asInput(input);
  }

  return asInput(input);
}

/**
 * Timelines, and messages and events the normalizers don't recognize, pass
 * through untouched: this hands the raw value back under the response's
 * declared input type, which is the same claim the response parse already
 * made about the JSON it came from.
 */
const asInput = (value: unknown): ScannerInputResponse["input"] =>
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- wire boundary (#555): see above
  value as ScannerInputResponse["input"];

/**
 * `input_type` and `input` are separate fields, so the discriminant on one
 * can't narrow the other. Under `input_type: "transcript"` any object is the
 * stored transcript; WireTranscript is the pre-normalization claim about it,
 * which is the same claim the response parse already made.
 */
const isWireTranscript = (input: unknown): input is WireTranscript =>
  isRecord(input);

/**
 * EventsData is `additionalProperties: true`, so `attachments` isn't part of
 * its generated type — read it back out and keep only the string entries the
 * resolver can substitute.
 */
const inputAttachments = (
  inputData: ScannerInputResponse["input_data"]
): Record<string, string> | undefined => {
  if (!isRecord(inputData)) {
    return undefined;
  }
  const raw = inputData["attachments"];
  if (!isRecord(raw)) {
    return undefined;
  }
  const attachments: Record<string, string> = {};
  for (const [id, text] of Object.entries(raw)) {
    if (typeof text === "string") {
      attachments[id] = text;
    }
  }
  return attachments;
};
