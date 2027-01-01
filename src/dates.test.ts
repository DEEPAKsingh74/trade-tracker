import { expect, it } from "vitest";
import { today, move, days } from "./dates";
it("uses device midnight", () =>
  expect(today(new Date(2027, 0, 1, 0, 0))).toBe("2027-01-01"));
it("moves across years", () =>
  expect(move("2027-01-01", -1)).toBe("2026-12-31"));
it("avoids skipping short months", () =>
  expect(move("2028-01-31", 1, true)).toBe("2028-02-01"));
it("includes leap day", () =>
  expect(days("2028-02-05", true).filter(Boolean)).toHaveLength(29));
it("starts weeks on Monday", () =>
  expect(days("2027-01-01", false)[0]).toBe("2026-12-28"));

import { timestamp, local } from "./trades";
import { zone } from "./dates";
it("preserves instants on both sides of daylight saving transitions", () => {
  for (const instant of [
    "2026-03-08T01:59:59-05:00",
    "2026-03-08T03:00:00-04:00",
    "2026-11-01T01:30:00-04:00",
    "2026-11-01T01:30:00-05:00",
  ]) {
    expect(timestamp(local(instant), instant)).toBe(instant);
  }
  if (zone === "America/New_York") {
    expect(() => timestamp("2026-03-08T02:30")).toThrow();
    expect(local("2026-03-08T07:00:00Z")).toBe("2026-03-08T03:00:00");
    expect(today(new Date("2027-01-01T00:01:00Z"))).toBe("2026-12-31");
  }
});
