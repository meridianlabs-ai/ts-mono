// @vitest-environment jsdom
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { describe, expect, it } from "vitest";

import { language } from "./tokenize";

const highlightStyle = HighlightStyle.define([
  { tag: tags.string, class: "string" },
  { tag: tags.number, class: "number" },
  { tag: tags.keyword, class: "keyword" },
]);

const highlight = (text: string) => {
  const crashes: unknown[] = [];
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc: text,
      extensions: [
        language,
        syntaxHighlighting(highlightStyle),
        EditorView.exceptionSink.of((crash) => crashes.push(crash)),
      ],
    }),
  });
  const spans = Array.from(view.contentDOM.querySelectorAll("span"), (span) => [
    span.textContent,
    span.className,
  ]);
  view.destroy();
  return { crashes, spans };
};

// Mounting the editor runs CodeMirror's own highlighter, as the app does. A
// "tags is not iterable" crash here means @lezer/common is installed twice, so
// the lockfile needs deduping (#767).
describe("sample filter highlighting", () => {
  it.each<[string, [string, string][]]>([
    ["i", []],
    ['id == "media"', [['"media"', "string"]]],
    ['id == "med', [['"med', "string"]]],
    [
      "epoch >= 2 and not has_error",
      [
        ["2", "number"],
        ["and", "keyword"],
        ["not", "keyword"],
      ],
    ],
    [
      "epoch not in (1, 2)",
      [
        ["not in", "keyword"],
        ["1", "number"],
        ["2", "number"],
      ],
    ],
  ])("highlights the strings, numbers and keywords in %s", (text, spans) => {
    expect(highlight(text)).toEqual({ crashes: [], spans });
  });
});
