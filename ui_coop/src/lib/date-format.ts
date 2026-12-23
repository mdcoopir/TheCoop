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
