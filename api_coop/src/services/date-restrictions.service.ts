export interface PropertyDateRestrictionRecord {
  id: string;
  restrictedDate: string; // YYYY-MM-DD
  noCheckIn: boolean;
  noCheckOut: boolean;
  repeatAnnually: boolean;
  label: string | null;
}

export interface DayRestrictionSummary {
  noCheckIn: boolean;
  noCheckOut: boolean;
  labels: string[];
}

export interface CheckInOutRestrictionValidation {
  valid: boolean;
  checkInBlocked: boolean;
  checkOutBlocked: boolean;
  error?: string;
}

function normalizeIsoDate(raw: string | Date): string {
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  return String(raw).trim().slice(0, 10);
}

function formatUsDate(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return isoDate;
  return `${m[2]}-${m[3]}-${m[1]}`;
}

export function matchesDateRestriction(
  targetIso: string,
  rule: Pick<PropertyDateRestrictionRecord, "restrictedDate" | "repeatAnnually">
): boolean {
  const target = normalizeIsoDate(targetIso);
  const restricted = normalizeIsoDate(rule.restrictedDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(target) || !/^\d{4}-\d{2}-\d{2}$/.test(restricted)) {
    return false;
  }
  if (rule.repeatAnnually) {
    return target.slice(5, 10) === restricted.slice(5, 10);
  }
  return target === restricted;
}

export function getDayRestrictionSummary(
  targetIso: string,
  rules: readonly PropertyDateRestrictionRecord[]
): DayRestrictionSummary {
  let noCheckIn = false;
  let noCheckOut = false;
  const labels: string[] = [];

  for (const rule of rules) {
    if (!matchesDateRestriction(targetIso, rule)) continue;
    if (rule.noCheckIn) noCheckIn = true;
    if (rule.noCheckOut) noCheckOut = true;
    const trimmed = rule.label?.trim();
    if (trimmed && !labels.includes(trimmed)) {
      labels.push(trimmed);
    }
  }

  return { noCheckIn, noCheckOut, labels };
}

/**
 * Validates that a requested stay's check-in date is not restricted from check-in
 * and check-out date is not restricted from check-out.
 * Staying *through* a restricted date (intermediate nights) is always allowed.
 */
export function validateCheckInCheckOutDateRestrictions(
  checkIn: string,
  checkOut: string,
  rules: readonly PropertyDateRestrictionRecord[]
): CheckInOutRestrictionValidation {
  if (!rules || rules.length === 0) {
    return { valid: true, checkInBlocked: false, checkOutBlocked: false };
  }

  const inSummary = getDayRestrictionSummary(checkIn, rules);
  const outSummary = getDayRestrictionSummary(checkOut, rules);

  if (inSummary.noCheckIn) {
    const labelSuffix = inSummary.labels.length > 0 ? ` (${inSummary.labels.join(", ")})` : "";
    return {
      valid: false,
      checkInBlocked: true,
      checkOutBlocked: outSummary.noCheckOut,
      error: `Check-in is not allowed on ${formatUsDate(checkIn)}${labelSuffix}. You may still stay through this date by checking in earlier.`,
    };
  }

  if (outSummary.noCheckOut) {
    const labelSuffix = outSummary.labels.length > 0 ? ` (${outSummary.labels.join(", ")})` : "";
    return {
      valid: false,
      checkInBlocked: false,
      checkOutBlocked: true,
      error: `Check-out is not allowed on ${formatUsDate(checkOut)}${labelSuffix}. Please choose an earlier or later check-out date.`,
    };
  }

  return { valid: true, checkInBlocked: false, checkOutBlocked: false };
}

/**
 * Expands an inclusive [startDate .. endDate] range into individual YYYY-MM-DD strings (max 31 days).
 */
export function expandInclusiveDateRange(startDate: string, endDate?: string | null): string[] {
  const start = normalizeIsoDate(startDate);
  const end = endDate ? normalizeIsoDate(endDate) : start;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start) {
    return [];
  }
  const dates: string[] = [];
  const cursor = new Date(`${start}T00:00:00Z`);
  const endDt = new Date(`${end}T00:00:00Z`);
  while (cursor <= endDt && dates.length < 31) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}
