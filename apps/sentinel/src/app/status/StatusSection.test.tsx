// @vitest-environment jsdom
import { QueryClient } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { STATUS } from "../../test/fixtures";
import { fakeApi, withProviders } from "../../test/providers";
import { statusOptions } from "../server/queries";

import { StatusSection } from "./StatusSection";

it("shows the status the API answers with", async () => {
  render(<StatusSection />, {
    wrapper: withProviders(
      fakeApi({ getStatus: () => Promise.resolve(STATUS) })
    ),
  });
  expect(await screen.findByText("Serving")).toBeTruthy();
});

it("keeps the last status when a later fetch fails", async () => {
  let calls = 0;
  const api = fakeApi({
    getStatus: () =>
      ++calls === 1
        ? Promise.resolve(STATUS)
        : Promise.reject(new Error("down")),
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(<StatusSection />, { wrapper: withProviders(api, client) });
  expect(await screen.findByText("Serving")).toBeTruthy();

  await client.refetchQueries({ queryKey: statusOptions(api).queryKey });

  expect(await screen.findByText(/could not be reached/)).toBeTruthy();
  expect(screen.getByText("Serving")).toBeTruthy();
});
