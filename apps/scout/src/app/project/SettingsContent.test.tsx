// @vitest-environment jsdom
import {
  act,
  cleanup,
  configure,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { byId, selectOption } from "../../test/webComponents";

import { SettingsContent } from "./SettingsContent";

configure({ asyncUtilTimeout: 5_000 });

describe("SettingsContent", { timeout: 15_000 }, () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("lets the user select every GenerateConfig effort option", async () => {
    const onChange = vi.fn();
    render(<SettingsContent config={{}} onChange={onChange} />);

    const effort = byId("field-effort");
    for (const level of ["low", "medium", "high", "xhigh", "max"] as const) {
      await selectOption(effort, level);
      expect(onChange).toHaveBeenLastCalledWith({
        generate_config: { effort: level },
      });
    }
  });

  it("lets the user select max reasoning effort", async () => {
    const onChange = vi.fn();
    render(<SettingsContent config={{}} onChange={onChange} />);

    await selectOption(byId("field-reasoning-effort"), "max");
    expect(onChange).toHaveBeenLastCalledWith({
      generate_config: { reasoning_effort: "max" },
    });
  });

  it("validates cache expiry against CachePolicy's case-sensitive units", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const ui = (expiry: string | null) => (
      <SettingsContent
        config={{
          generate_config: { cache: { expiry, per_epoch: true, scopes: {} } },
        }}
        onChange={onChange}
      />
    );
    const { rerender } = render(ui(null));

    const errorVisible = () => screen.queryByText(/Invalid format/) !== null;

    for (const valid of [
      null,
      "",
      "30s",
      "30m",
      "24h",
      "7D",
      "1W",
      "6M",
      "1Y",
    ]) {
      rerender(ui(valid));
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(errorVisible(), `expected "${String(valid)}" to be valid`).toBe(
        false
      );
    }

    for (const invalid of [
      "30S",
      "24H",
      "7d",
      "1w",
      "1y",
      "10",
      "-5s",
      "abc",
    ]) {
      rerender(ui(invalid));
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(errorVisible(), `expected "${invalid}" to be invalid`).toBe(true);
    }
  });
});
