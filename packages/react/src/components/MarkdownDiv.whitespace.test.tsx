// @vitest-environment jsdom
import { render as renderUi } from "@testing-library/react";
import { ReactElement } from "react";
import { describe, expect, it } from "vitest";

import { TrustedContentWrapper } from "../test/content-trust";

import { MarkdownDiv } from "./MarkdownDiv";

// These tests exercise the rich rendering path, which needs trusted content.
const render = (ui: ReactElement) =>
  renderUi(ui, { wrapper: TrustedContentWrapper });

describe("MarkdownDiv whitespace handling", () => {
  it("renders into a .markdown-content root", () => {
    const { container } = render(<MarkdownDiv markdown="text" />);
    expect(container.querySelector(".markdown-content")).not.toBeNull();
  });

  // Regression guard: markdown-it-mathjax3 pretty-prints its SVG output with
  // newlines/indentation around each `<span id="mjx-…">`. If `.markdown-content`
  // inherits `white-space: pre-wrap` from an ancestor, those newlines become
  // real line breaks and every inline formula stacks onto its own line. The
  // `.markdown-content { white-space: normal }` rule must neutralize that.
  it("forces white-space: normal even inside a pre-wrap ancestor", () => {
    document.body.innerHTML = `<div style="white-space: pre-wrap"><div class="markdown-content">x</div></div>`;
    const markdown = document.querySelector(".markdown-content");
    expect(markdown).toBeInstanceOf(HTMLElement);
    if (!(markdown instanceof HTMLElement)) return;
    expect(getComputedStyle(markdown).whiteSpace).toBe("normal");
  });
});
