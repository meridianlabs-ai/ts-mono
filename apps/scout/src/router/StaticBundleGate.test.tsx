// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it } from "vitest";

import { apiScoutServer } from "../api/api-scout-server";
import { apiScoutStatic } from "../api/static-http/api-scout-static";
import { createTestWrapper } from "../test/test-utils";

import { StaticBundleGate } from "./StaticBundleGate";

afterEach(cleanup);

const renderAt = (api: Parameters<typeof createTestWrapper>[0]) =>
  render(
    <MemoryRouter initialEntries={["/project"]}>
      <Routes>
        <Route path="/" element={<div>index</div>} />
        <Route
          path="/project"
          element={
            <StaticBundleGate>
              <div>project</div>
            </StaticBundleGate>
          }
        />
      </Routes>
    </MemoryRouter>,
    { wrapper: createTestWrapper(api) }
  );

describe("StaticBundleGate", () => {
  it("renders the page against a live server", () => {
    renderAt(apiScoutServer());
    expect(screen.getByText("project")).toBeTruthy();
  });

  it("sends a static bundle to the index", () => {
    renderAt(apiScoutStatic());
    expect(screen.getByText("index")).toBeTruthy();
    expect(screen.queryByText("project")).toBeNull();
  });
});
