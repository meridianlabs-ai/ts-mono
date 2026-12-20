import { expect, it, vi } from "vitest";

import { ApiError } from "@tsmono/util";

import { createQueryClient } from "./queryClient";

const failWith = async (error: Error) => {
  const onUnauthorized = vi.fn();
  const client = createQueryClient(onUnauthorized);
  let calls = 0;
  await client
    .query({
      queryKey: ["x"],
      queryFn: () => {
        calls++;
        return Promise.reject(error);
      },
    })
    .catch(() => undefined);
  return { onUnauthorized, calls };
};

it("calls onUnauthorized once on a 401, without retrying", async () => {
  const { onUnauthorized, calls } = await failWith(new ApiError(401, "no"));
  expect(onUnauthorized).toHaveBeenCalledTimes(1);
  expect(calls).toBe(1);
});

it("does not call onUnauthorized on a 500", async () => {
  // A 500 is retried; skip the retry delays.
  globalThis.__TEST_DISABLE_RETRY = true;
  try {
    const { onUnauthorized } = await failWith(new ApiError(500, "boom"));
    expect(onUnauthorized).not.toHaveBeenCalled();
  } finally {
    globalThis.__TEST_DISABLE_RETRY = undefined;
  }
});
