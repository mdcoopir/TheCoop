import { describe, expect, it } from "vitest";
import { formatUsDate, formatUsDateRange, parseUserDateInput } from "./date-format";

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

  it("parses US date formats, compact MMDDYYYY, ISO fallback, and rejects impossible dates", () => {
    expect(parseUserDateInput("07-15-2027", false)).toEqual({
      kind: "valid",
      iso: "2027-07-15",
      year: 2027,
      month: 6,
    });
    expect(parseUserDateInput("7/4/2027", false)).toEqual({
      kind: "valid",
      iso: "2027-07-04",
      year: 2027,
      month: 6,
    });
    expect(parseUserDateInput("07152027", false)).toEqual({
      kind: "valid",
      iso: "2027-07-15",
      year: 2027,
      month: 6,
    });
    expect(parseUserDateInput("2027-07-15", false)).toEqual({
      kind: "valid",
      iso: "2027-07-15",
      year: 2027,
      month: 6,
    });
    // 2-digit year waits until commit so typing 2027 doesn't jump to 2020
    expect(parseUserDateInput("7/4/27", false)).toEqual({ kind: "incomplete" });
    expect(parseUserDateInput("7/4/27", true)).toEqual({
      kind: "valid",
      iso: "2027-07-04",
      year: 2027,
      month: 6,
    });
    expect(parseUserDateInput("5/14/82", true)).toEqual({
      kind: "valid",
      iso: "1982-05-14",
      year: 1982,
      month: 4,
    });
    // Impossible calendar date
    expect(parseUserDateInput("02-30-2027", false).kind).toBe("invalid");
    expect(parseUserDateInput("not-a-date", false).kind).toBe("invalid");
  });
});
