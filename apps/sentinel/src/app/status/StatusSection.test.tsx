// @vitest-environment jsdom
import { QueryClient } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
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

it("clears the could-not-be-reached message after a later success", async () => {
  let calls = 0;
  const api = fakeApi({
    getStatus: () =>
      ++calls === 2
        ? Promise.reject(new Error("down"))
        : Promise.resolve(STATUS),
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(<StatusSection />, { wrapper: withProviders(api, client) });
  expect(await screen.findByText("Serving")).toBeTruthy();
  const queryKey = statusOptions(api).queryKey;
  await client.refetchQueries({ queryKey });
  expect(await screen.findByText(/could not be reached/)).toBeTruthy();
  await client.refetchQueries({ queryKey });
  await waitFor(() =>
    expect(screen.queryByText(/could not be reached/)).toBeNull()
  );
  expect(screen.getByText("Serving")).toBeTruthy();
});

it("keeps showing the error while the server is never reachable", async () => {
  let release: () => void = () => undefined;
  let calls = 0;
  const api = fakeApi({
    getStatus: () => {
      if (++calls === 1) return Promise.reject(new Error("down"));
      return new Promise((_, reject) => {
        release = () => reject(new Error("still down"));
      });
    },
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(<StatusSection />, { wrapper: withProviders(api, client) });
  expect(await screen.findByTestId("error-panel")).toBeTruthy();

  const refetch = client.refetchQueries({
    queryKey: statusOptions(api).queryKey,
  });
  await waitFor(() => expect(calls).toBe(2));
  expect(screen.getByTestId("error-panel").textContent).toContain("down");
  expect(screen.queryByRole("progressbar")).toBeNull();

  release();
  await refetch;
  expect(await screen.findByText(/still down/)).toBeTruthy();
  expect(screen.queryByRole("progressbar")).toBeNull();
});
