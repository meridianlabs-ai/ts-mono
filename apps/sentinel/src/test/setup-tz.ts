import { vi } from "vitest";

// The chart labels times in the viewer's local time. Tests fix a zone with a
// half-hour offset from UTC, so a time shown in UTC, or rounded to the hour
// in UTC, fails them.
vi.stubEnv("TZ", "Asia/Kolkata");
