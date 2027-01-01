import { describe, expect, it } from "vitest";
import { duration } from "./format";

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

describe("elapsed time display", () => {
  it("converts the same cumulative time for each unit", () => {
    const total = 2443 * hour + 38 * minute + 50_958;
    expect(duration(total, "Hours")).toBe("2,443h 38m");
    expect(duration(total, "Days")).toBe("101.82d");
    expect(duration(total, "Weeks")).toBe("14.55wk");
    expect(duration(total, "Months")).toBe("3.39mo");
  });

  it("automatically picks a scale at each elapsed time boundary", () => {
    expect(duration(0, "Auto")).toBe("0m");
    expect(duration(1, "Auto")).toBe("<1m");
    expect(duration(day - 1, "Auto")).toBe("23h 59m");
    expect(duration(day, "Auto")).toBe("1d");
    expect(duration(7 * day, "Auto")).toBe("1wk");
    expect(duration(28 * day, "Auto")).toBe("4wk");
    expect(duration(30 * day, "Auto")).toBe("1mo");
  });

  it("breaks elapsed time into whole days, hours and minutes before rounding", () => {
    expect(duration(53 * hour, "Precise")).toBe("2d and 5h");
    const elapsed = 2 * day + hour + 12 * minute;
    expect(duration(elapsed, "Days")).toBe("2.05d");
    expect(duration(elapsed, "Precise")).toBe("2d, 1h, and 12m");
    expect(duration(elapsed - 1, "Precise")).toBe("2d, 1h, and 11m");
  });

  it("omits empty units and keeps short durations visible in Precise", () => {
    expect(duration(0, "Precise")).toBe("0m");
    expect(duration(1, "Precise")).toBe("<1m");
    expect(duration(day - 1, "Precise")).toBe("23h and 59m");
    expect(duration(day, "Precise")).toBe("1d");
    expect(duration(30 * day + minute, "Precise")).toBe("30d and 1m");
  });

  it("keeps tiny nonzero durations distinct from zero", () => {
    expect(duration(minute, "Months")).toBe("<0.01mo");
    expect(duration(0, "Months")).toBe("0mo");
  });
});
