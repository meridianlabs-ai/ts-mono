// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";

import { apiScoutStatic } from "../../api/static-http/api-scout-static";
import { createTestWrapper } from "../../test/test-utils";

import { TranscriptFilterBar } from "./TranscriptFilterBar";

afterEach(cleanup);

describe("TranscriptFilterBar copy button", () => {
  test("shows a disabled Copy before any filter code arrives", () => {
    render(<TranscriptFilterBar includeColumnPicker={false} />, {
      wrapper: createTestWrapper(),
    });
    expect(screen.getByTitle("Copy Filter")).toHaveProperty("disabled", true);
  });

  test("hides Copy in a static bundle", () => {
    render(<TranscriptFilterBar includeColumnPicker={false} />, {
      wrapper: createTestWrapper(apiScoutStatic()),
    });
    expect(screen.queryByTitle("Copy Filter")).toBeNull();
  });
});
