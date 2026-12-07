// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { StrictMode, useState } from "react";
import { flushSync } from "react-dom";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useSearchParamSync } from "./useSearchParamSync";

afterEach(cleanup);

const Harness = ({
  initial,
  onAdopt,
}: {
  initial?: string;
  onAdopt: (param: string) => void;
}) => {
  const [value, setValue] = useState(initial);
  // "d" stands for a link that spells out the app's default, kept as none.
  useSearchParamSync("k", value, (param) => {
    onAdopt(param);
    const kept = param === "d" ? undefined : param;
    setValue(kept);
    return kept;
  });
  return (
    <>
      <output>{value ?? "(none)"}</output>
      <button onClick={() => setValue("b")}>set b</button>
      <button onClick={() => setValue(undefined)}>clear</button>
    </>
  );
};

const renderAt = (url: string, initial?: string) => {
  const onAdopt = vi.fn<(param: string) => void>();
  const router = createMemoryRouter(
    [
      {
        path: "*",
        element: <Harness initial={initial} onAdopt={onAdopt} />,
      },
    ],
    { initialEntries: [url] }
  );
  const openedKey = router.state.location.key;
  // StrictMode re-runs effects with stale values, as the apps do in dev.
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>
  );
  const search = () => router.state.location.search;
  const navigated = () => router.state.location.key !== openedKey;
  return { router, onAdopt, search, navigated };
};

describe("useSearchParamSync", () => {
  it("writes the value into the URL, replacing the entry, and follows changes", () => {
    const { router, onAdopt, search } = renderAt("/?other=1", "a");

    expect(search()).toBe("?other=1&k=a");
    expect(router.state.historyAction).toBe("REPLACE");

    fireEvent.click(screen.getByText("set b"));
    expect(search()).toBe("?other=1&k=b");

    fireEvent.click(screen.getByText("clear"));
    expect(search()).toBe("?other=1");
    expect(onAdopt).not.toHaveBeenCalled();
  });

  it("adopts the param of the opened URL instead of overwriting it", () => {
    const { onAdopt, search, navigated } = renderAt("/?k=x", "a");

    expect(onAdopt).toHaveBeenCalledWith("x");
    expect(screen.getByRole("status").textContent).toBe("x");
    expect(search()).toBe("?k=x");
    expect(navigated()).toBe(false);
  });

  it("replaces an adopted param with the value the app keeps", () => {
    const { onAdopt, search } = renderAt("/?k=d");

    expect(onAdopt).toHaveBeenCalledWith("d");
    expect(screen.getByRole("status").textContent).toBe("(none)");
    expect(search()).toBe("");
  });

  it("adopts an empty param as a value of its own", () => {
    const { onAdopt, search } = renderAt("/?k=", "a");

    expect(onAdopt).toHaveBeenCalledWith("");
    expect(search()).toBe("?k=");
  });

  it("adopts a param that a later navigation brings", async () => {
    const { router, onAdopt, search } = renderAt("/", "a");

    await act(() => router.navigate("/?k=y"));

    expect(onAdopt).toHaveBeenCalledWith("y");
    expect(screen.getByRole("status").textContent).toBe("y");
    expect(search()).toBe("?k=y");
  });

  it("writes the value back when a navigation drops the param", async () => {
    const { router, onAdopt, search } = renderAt("/", "a");

    await act(() => router.navigate("/elsewhere"));

    expect(router.state.location.pathname).toBe("/elsewhere");
    expect(search()).toBe("?k=a");
    expect(onAdopt).not.toHaveBeenCalled();
  });

  it("keeps the latest value when it changes again before the URL renders", () => {
    const { onAdopt, search } = renderAt("/");

    act(() => {
      flushSync(() => fireEvent.click(screen.getByText("set b")));
      flushSync(() => fireEvent.click(screen.getByText("clear")));
    });

    expect(screen.getByRole("status").textContent).toBe("(none)");
    expect(search()).toBe("");
    expect(onAdopt).not.toHaveBeenCalled();
  });

  it("corrects a navigation that carried the old param past an unrendered write", async () => {
    const { router, onAdopt, search } = renderAt("/?k=a", "a");

    await act(async () => {
      flushSync(() => fireEvent.click(screen.getByText("set b")));
      await router.navigate("/next?k=a");
    });

    expect(router.state.location.pathname).toBe("/next");
    expect(screen.getByRole("status").textContent).toBe("b");
    expect(search()).toBe("?k=b");
    expect(onAdopt).not.toHaveBeenCalled();
  });

  it("adopts a link that matches a write an earlier navigation superseded", async () => {
    const { router, onAdopt, search } = renderAt("/?k=a", "a");

    await act(async () => {
      flushSync(() => fireEvent.click(screen.getByText("set b")));
      await router.navigate("/?k=c");
    });
    expect(screen.getByRole("status").textContent).toBe("c");

    await act(() => router.navigate("/?k=b"));

    expect(onAdopt).toHaveBeenLastCalledWith("b");
    expect(screen.getByRole("status").textContent).toBe("b");
    expect(search()).toBe("?k=b");
  });
});
