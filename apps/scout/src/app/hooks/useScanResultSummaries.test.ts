// @vitest-environment jsdom
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { from } from "arquero";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { server } from "../../test/setup-msw";
import { createTestWrapper } from "../../test/test-utils";
import { topicQueries } from "../server/queries";
import { useScanDataframe } from "../server/useScanDataframe";

import { scanResultDataQuery } from "./scanResultQueries";
import { useScanResultSummaries } from "./useScanResultSummaries";

const row = (identifier: string) => ({
  identifier,
  uuid: identifier,
  label: `label-${identifier}`,
  input_type: "transcript",
  value_type: "number",
  value: 1,
  event_references: "[]",
  message_references: "[]",
  transcript_metadata: "{}",
});

describe("useScanResultSummaries", () => {
  it("parses each row of the table into a summary", async () => {
    const table = from([row("r1"), row("r2")]);
    const { result } = renderHook(() => useScanResultSummaries(table), {
      wrapper: createTestWrapper(),
    });

    expect(result.current.isLoading).toBe(true);
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(result.current.data.map((s) => s.identifier)).toEqual(["r1", "r2"]);
    expect(result.current.error).toBeNull();
  });

  it("answers immediately with no summaries for an absent or empty table", () => {
    const wrapper = createTestWrapper();
    const absent = renderHook(() => useScanResultSummaries(undefined), {
      wrapper,
    });
    expect(absent.result.current).toEqual({
      data: [],
      isLoading: false,
      error: null,
    });

    const empty = renderHook(() => useScanResultSummaries(from([])), {
      wrapper,
    });
    expect(empty.result.current.isLoading).toBe(false);
    expect(empty.result.current.data).toEqual([]);
  });
});

// The rows each scanner's dataframe endpoint serves; a test edits them to
// model a running scan writing more results between fetches.
const serveScanners = (
  rows: Record<string, string[]>,
  revision = { current: 1 }
) => {
  server.use(
    http.get("*/api/v2/scans/:dir/:scan/:scanner", ({ params }) => {
      const ids = rows[String(params.scanner)] ?? [];
      const table = from(
        ids.map((id) => ({
          ...row(id),
          label: `label-${id}-r${revision.current}`,
        }))
      );
      return HttpResponse.arrayBuffer(
        Uint8Array.from(table.toArrowIPC()).buffer
      );
    })
  );
};

const dataframeParams = (scanner: string) => ({
  scansDir: "/scans",
  scanPath: "scan_id=one",
  scanner,
});

// Summaries of the selected scanner's dataframe, as the result page and the
// list read them, with every render's identifiers recorded.
const renderSelectedSummaries = (scanner: string) => {
  const renders: string[][] = [];
  const view = renderHook(
    ({ scanner }: { scanner: string }) => {
      const queryClient = useQueryClient();
      const { data: table } = useScanDataframe(dataframeParams(scanner));
      const { data } = useScanResultSummaries(table);
      renders.push(data.map((s) => s.identifier));
      return { data, queryClient };
    },
    { wrapper: createTestWrapper(), initialProps: { scanner } }
  );
  return { ...view, renders };
};

describe("useScanResultSummaries across dataframe refetches", () => {
  it("keeps the previous summaries while a refetched table parses", async () => {
    const rows = { alpha: ["a1", "a2"] };
    serveScanners(rows);
    const { result, renders } = renderSelectedSummaries("alpha");
    await waitFor(() => {
      expect(result.current.data).toHaveLength(2);
    });

    // A running scan's update refetches the same scanner's dataframe.
    rows.alpha = ["a1", "a2", "a3"];
    const settled = renders.length;
    await act(() =>
      result.current.queryClient.invalidateQueries(topicQueries("scans"))
    );
    await waitFor(() => {
      expect(result.current.data).toHaveLength(3);
    });

    expect(renders.slice(settled).filter((ids) => ids.length === 0)).toEqual(
      []
    );
  });

  it("never shows one scanner's summaries for another", async () => {
    serveScanners({ alpha: ["a1", "a2"], beta: ["b1"] });
    const { result, rerender, renders } = renderSelectedSummaries("alpha");
    await waitFor(() => {
      expect(result.current.data).toHaveLength(2);
    });

    const switched = renders.length;
    rerender({ scanner: "beta" });
    await waitFor(() => {
      expect(result.current.data.map((s) => s.identifier)).toEqual(["b1"]);
    });

    expect(
      renders.slice(switched).filter((ids) => ids.some((id) => id[0] === "a"))
    ).toEqual([]);
  });
});

describe("scanResultDataQuery across dataframe refetches", () => {
  // The selected row of the selected scanner's dataframe, as the result page
  // reads it, with every render's state recorded.
  const renderSelectedRow = (row: string) => {
    const renders: string[] = [];
    const view = renderHook(
      ({ row }: { row: string }) => {
        const queryClient = useQueryClient();
        const { data: table } = useScanDataframe(dataframeParams("alpha"));
        const query = useQuery(scanResultDataQuery(table, row));
        renders.push(
          query.isPending ? "pending" : (query.data?.label ?? "none")
        );
        return { query, queryClient };
      },
      { wrapper: createTestWrapper(), initialProps: { row } }
    );
    return { ...view, renders };
  };

  it("keeps the row showing while a refetched table parses, then updates it", async () => {
    const revision = { current: 1 };
    serveScanners({ alpha: ["a1", "a2"] }, revision);
    const { result, renders } = renderSelectedRow("a1");
    await waitFor(() => {
      expect(result.current.query.data?.label).toBe("label-a1-r1");
    });

    revision.current = 2;
    const settled = renders.length;
    await act(() =>
      result.current.queryClient.invalidateQueries(topicQueries("scans"))
    );
    await waitFor(() => {
      expect(result.current.query.data?.label).toBe("label-a1-r2");
    });

    expect(
      renders.slice(settled).filter((r) => !r.startsWith("label-a1-"))
    ).toEqual([]);
  });

  it("never shows the previous row for the next one", async () => {
    serveScanners({ alpha: ["a1", "a2"] });
    const { result, rerender, renders } = renderSelectedRow("a1");
    await waitFor(() => {
      expect(result.current.query.data?.identifier).toBe("a1");
    });

    const moved = renders.length;
    rerender({ row: "a2" });
    await waitFor(() => {
      expect(result.current.query.data?.identifier).toBe("a2");
    });

    expect(
      renders.slice(moved).filter((r) => r.startsWith("label-a1-"))
    ).toEqual([]);
  });
});

describe("scanResultDataQuery", () => {
  it("resolves the matching row, and null when no row matches", async () => {
    const table = from([row("r1"), row("r2")]);
    const wrapper = createTestWrapper();

    const hit = renderHook(() => useQuery(scanResultDataQuery(table, "r2")), {
      wrapper,
    });
    await waitFor(() => {
      expect(hit.result.current.isSuccess).toBe(true);
    });
    expect(hit.result.current.data?.identifier).toBe("r2");

    const miss = renderHook(
      () => useQuery(scanResultDataQuery(table, "nope")),
      { wrapper }
    );
    await waitFor(() => {
      expect(miss.result.current.isSuccess).toBe(true);
    });
    expect(miss.result.current.data).toBeNull();
  });

  it("is disabled until both a table and a row identifier exist", () => {
    const table = from([row("r1")]);
    const wrapper = createTestWrapper();
    const noRow = renderHook(
      () => useQuery(scanResultDataQuery(table, undefined)),
      { wrapper }
    );
    const noTable = renderHook(
      () => useQuery(scanResultDataQuery(undefined, "r1")),
      { wrapper }
    );
    expect(noRow.result.current.fetchStatus).toBe("idle");
    expect(noTable.result.current.fetchStatus).toBe("idle");
  });
});
