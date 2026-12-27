/**
 * Formats an ISO date ("YYYY-MM-DD" or ISO timestamp) or Date into US "MM-DD-YYYY" format.
 * Extracts calendar date components directly from YYYY-MM-DD strings to prevent timezone shift.
 */
export function formatUsDate(value: string | Date | null | undefined): string {
  if (!value) return "";

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return "";

    const isoDateMatch = /^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/.exec(trimmed);
    if (isoDateMatch) {
      const [, year, month, day] = isoDateMatch;
      return `${month}-${day}-${year}`;
    }

    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return trimmed;
    const mm = String(parsed.getMonth() + 1).padStart(2, "0");
    const dd = String(parsed.getDate()).padStart(2, "0");
    const yyyy = parsed.getFullYear();
    return `${mm}-${dd}-${yyyy}`;
  }

  if (Number.isNaN(value.getTime())) return "";
  const mm = String(value.getMonth() + 1).padStart(2, "0");
  const dd = String(value.getDate()).padStart(2, "0");
  const yyyy = value.getFullYear();
  return `${mm}-${dd}-${yyyy}`;
}

export function formatUsDateRange(
  start: string | Date | null | undefined,
  end: string | Date | null | undefined,
  separator = " – "
): string {
  const s = formatUsDate(start);
  const e = formatUsDate(end);
  if (s && e) return `${s}${separator}${e}`;
  return s || e || "";
}

export function toIsoDate(year: number, monthZeroIndexed: number, day: number): string {
  const m = String(monthZeroIndexed + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

export function getTodayParts(): { year: number; month: number; day: number; iso: string } {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();
  return { year, month, day, iso: toIsoDate(year, month, day) };
}

export function parseIsoYearMonth(iso: string): { year: number; month: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  if (month < 0 || month > 11) return null;
  return { year, month };
}

export type ParsedDateResult =
  | { kind: "empty" }
  | { kind: "incomplete" }
  | { kind: "invalid"; message: string }
  | { kind: "valid"; iso: string; year: number; month: number };

function validateCalendarParts(
  year: number,
  monthOneIndexed: number,
  day: number
): ParsedDateResult {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(monthOneIndexed) ||
    !Number.isInteger(day) ||
    year < 1900 ||
    year > 2100 ||
    monthOneIndexed < 1 ||
    monthOneIndexed > 12 ||
    day < 1 ||
    day > 31
  ) {
    return { kind: "invalid", message: "Enter a valid date (MM-DD-YYYY)." };
  }

  const dt = new Date(year, monthOneIndexed - 1, day);
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== monthOneIndexed - 1 ||
    dt.getDate() !== day
  ) {
    return { kind: "invalid", message: "Enter a valid calendar date (MM-DD-YYYY)." };
  }

  return {
    kind: "valid",
    iso: toIsoDate(year, monthOneIndexed - 1, day),
    year,
    month: monthOneIndexed - 1,
  };
}

/**
 * Parses user-typed dates in US format (MM-DD-YYYY, M/D/YYYY, MMDDYYYY, or M/D/YY on commit)
 * as well as pasted ISO YYYY-MM-DD strings.
 */
export function parseUserDateInput(raw: string, onCommit: boolean): ParsedDateResult {
  const trimmed = raw.trim();
  if (!trimmed) return { kind: "empty" };

  // US format with -, /, ., or space separators
  const usMatch = /^(\d{1,2})[\/\-.\s](\d{1,2})[\/\-.\s](\d{2}|\d{4})$/.exec(trimmed);
  if (usMatch) {
    const month = Number(usMatch[1]);
    const day = Number(usMatch[2]);
    const yearStr = usMatch[3]!;
    if (yearStr.length === 2) {
      if (!onCommit) return { kind: "incomplete" };
      const twoDigit = Number(yearStr);
      // Treat 2-digit years 00-49 as 2000s, 50-99 as 1900s (friendly for birth dates & near-term stays)
      const fullYear = twoDigit >= 50 ? 1900 + twoDigit : 2000 + twoDigit;
      return validateCalendarParts(fullYear, month, day);
    }
    return validateCalendarParts(Number(yearStr), month, day);
  }

  // ISO format fallback (YYYY-MM-DD)
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    return validateCalendarParts(
      Number(isoMatch[1]),
      Number(isoMatch[2]),
      Number(isoMatch[3])
    );
  }

  // 8-digit compact US format (MMDDYYYY)
  const compactMatch = /^(\d{2})(\d{2})(\d{4})$/.exec(trimmed);
  if (compactMatch) {
    return validateCalendarParts(
      Number(compactMatch[3]),
      Number(compactMatch[1]),
      Number(compactMatch[2])
    );
  }

  // While typing, tolerate partial numeric/separator input without flashing errors
  if (!onCommit && /^[\d\/\-.\s]*$/.test(trimmed) && trimmed.length <= 10) {
    return { kind: "incomplete" };
  }

  return { kind: "invalid", message: "Use MM-DD-YYYY format (e.g. 07-15-2027)." };
}
