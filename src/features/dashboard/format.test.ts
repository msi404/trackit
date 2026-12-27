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

  it("keeps tiny nonzero durations distinct from zero", () => {
    expect(duration(minute, "Months")).toBe("<0.01mo");
    expect(duration(0, "Months")).toBe("0mo");
  });
});
