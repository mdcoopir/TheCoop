import { describe, expect, it } from "vitest";
import { formatUsDate, formatUsDateRange } from "./date-format";

describe("date-format (MM-DD-YYYY)", () => {
  it("formats YYYY-MM-DD strings without timezone drift", () => {
    expect(formatUsDate("2026-12-20")).toBe("12-20-2026");
    expect(formatUsDate("2027-01-05")).toBe("01-05-2027");
  });

  it("formats ISO timestamps into MM-DD-YYYY", () => {
    expect(formatUsDate("2026-07-04T00:00:00.000Z")).toBe("07-04-2026");
  });

  it("handles empty and nullish values safely", () => {
    expect(formatUsDate(null)).toBe("");
    expect(formatUsDate(undefined)).toBe("");
    expect(formatUsDate("")).toBe("");
  });

  it("formats date ranges cleanly", () => {
    expect(formatUsDateRange("2026-12-24", "2026-12-27")).toBe("12-24-2026 – 12-27-2026");
    expect(formatUsDateRange("2026-12-24", "2026-12-27", " to ")).toBe("12-24-2026 to 12-27-2026");
  });
});
