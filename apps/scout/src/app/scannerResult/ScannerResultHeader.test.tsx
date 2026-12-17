// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  createAppConfig,
  createScanResultData,
} from "../../test/objectFactories";
import type { ScannerInput } from "../../types/api-types";

import { ScannerResultHeader } from "./ScannerResultHeader";

afterEach(cleanup);

// A transcript row whose input is still loading or failed to load (no input
// data), or is stored by reference (a loaded null input): only the row's own
// columns.
const transcriptRow = createScanResultData({
  inputType: "transcript",
  transcriptTaskSet: "mirrorcode",
  transcriptModel: "openai/gpt-5",
});

const renderHeader = (collapsed: boolean, inputData?: ScannerInput) =>
  render(
    <ScannerResultHeader
      inputData={inputData}
      resultData={transcriptRow}
      appConfig={createAppConfig()}
      collapsed={collapsed}
    />
  );

describe.each<[string, ScannerInput | undefined]>([
  ["without input data", undefined],
  ["with a null input", { input_type: "transcript", input: null }],
])("ScannerResultHeader %s", (_, inputData) => {
  it("shows the transcript headings from the row", () => {
    renderHeader(false, inputData);
    screen.getByText("Model");
    screen.getByText("openai/gpt-5");
    screen.getByText("mirrorcode");
  });

  it("shows the collapsed transcript bar from the row", () => {
    renderHeader(true, inputData);
    screen.getByText("mirrorcode");
    // The bar has no headings: "Model" would mean the full header rendered.
    expect(screen.queryByText("Model")).toBeNull();
  });
});
