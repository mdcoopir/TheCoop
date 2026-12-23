export type SystemBannerTone = "INFO" | "SUCCESS" | "WARNING" | "ALERT" | "CELEBRATION";
export type SystemBannerScheduleStatus = "EMPTY" | "SCHEDULED" | "ACTIVE" | "EXPIRED";

export const SYSTEM_MESSAGE_OVERLAP_WARN_THRESHOLD = 3;

export interface SystemMessageWindow {
  id?: string;
  message: string;
  tone?: string;
  startsAt: Date | null | undefined;
  endsAt: Date | null | undefined;
}

export interface SystemMessageRecord {
  id: string;
  message: string;
  tone: string;
  startsAt: Date | null;
  endsAt: Date | null;
  createdAt?: Date;
  updatedAt: Date;
}

const TONE_PRIORITY: Record<string, number> = {
  ALERT: 0,
  WARNING: 1,
  CELEBRATION: 2,
  INFO: 3,
  SUCCESS: 4,
};

/**
 * Evaluates whether a system message is currently active using half-open
 * interval semantics [startsAt, endsAt):
 * - startsAt = null means starts immediately (-Infinity)
 * - endsAt = null means never expires (+Infinity)
 */
export function evaluateSystemBannerStatus(
  input: {
    message: string | null | undefined;
    startsAt: Date | null | undefined;
    endsAt: Date | null | undefined;
  },
  now: Date = new Date()
): SystemBannerScheduleStatus {
  if (!input.message || !input.message.trim()) {
    return "EMPTY";
  }
  const nowMs = now.getTime();
  if (input.startsAt && nowMs < input.startsAt.getTime()) {
    return "SCHEDULED";
  }
  if (input.endsAt && nowMs >= input.endsAt.getTime()) {
    return "EXPIRED";
  }
  return "ACTIVE";
}

/**
 * Returns true if two half-open timeboxes [startA, endA) and [startB, endB) overlap.
 * Back-to-back messages (endA === startB) do NOT overlap.
 */
export function doSystemMessageWindowsOverlap(
  a: { startsAt: Date | null | undefined; endsAt: Date | null | undefined },
  b: { startsAt: Date | null | undefined; endsAt: Date | null | undefined }
): boolean {
  const aStart = a.startsAt ? a.startsAt.getTime() : Number.NEGATIVE_INFINITY;
  const aEnd = a.endsAt ? a.endsAt.getTime() : Number.POSITIVE_INFINITY;
  const bStart = b.startsAt ? b.startsAt.getTime() : Number.NEGATIVE_INFINITY;
  const bEnd = b.endsAt ? b.endsAt.getTime() : Number.POSITIVE_INFINITY;

  return aStart < bEnd && bStart < aEnd;
}

/**
 * Sweep-line calculation of the maximum number of simultaneous overlapping
 * half-open intervals [start, end). Back-to-back intervals (end === nextStart)
 * do NOT increment concurrency.
 */
export function computeMaxConcurrentSystemMessages(
  windows: Array<{ startsAt: Date | null | undefined; endsAt: Date | null | undefined }>
): number {
  if (windows.length === 0) return 0;

  const events: Array<{ time: number; delta: number }> = [];
  for (const w of windows) {
    const start = w.startsAt ? w.startsAt.getTime() : Number.NEGATIVE_INFINITY;
    const end = w.endsAt ? w.endsAt.getTime() : Number.POSITIVE_INFINITY;
    if (start >= end) continue;
    events.push({ time: start, delta: 1 });
    if (Number.isFinite(end)) {
      events.push({ time: end, delta: -1 });
    }
  }

  events.sort((a, b) => {
    if (a.time !== b.time) return a.time - b.time;
    // Process ends (-1) before starts (+1) for half-open [start, end)
    return a.delta - b.delta;
  });

  let current = 0;
  let maxConcurrent = 0;
  for (const ev of events) {
    current += ev.delta;
    if (current > maxConcurrent) {
      maxConcurrent = current;
    }
  }
  return maxConcurrent;
}

/**
 * Computes the peak number of simultaneous system messages during `candidate`'s
 * timebox (including `candidate` itself) and returns a warning when > 3 overlap.
 */
export function evaluateOverlapWarningForCandidate(
  candidate: { startsAt: Date | null | undefined; endsAt: Date | null | undefined },
  existing: Array<{
    id?: string;
    startsAt: Date | null | undefined;
    endsAt: Date | null | undefined;
  }>,
  excludeId?: string
): { peakConcurrent: number; warning: string | null } {
  const candStart = candidate.startsAt ? candidate.startsAt.getTime() : Number.NEGATIVE_INFINITY;
  const candEnd = candidate.endsAt ? candidate.endsAt.getTime() : Number.POSITIVE_INFINITY;

  const clampedOverlaps: Array<{ startsAt: Date | null; endsAt: Date | null }> = [
    {
      startsAt: Number.isFinite(candStart) ? new Date(candStart) : null,
      endsAt: Number.isFinite(candEnd) ? new Date(candEnd) : null,
    },
  ];

  for (const item of existing) {
    if (excludeId && item.id === excludeId) continue;
    if (!doSystemMessageWindowsOverlap(candidate, item)) continue;
    const itemStart = item.startsAt ? item.startsAt.getTime() : Number.NEGATIVE_INFINITY;
    const itemEnd = item.endsAt ? item.endsAt.getTime() : Number.POSITIVE_INFINITY;
    const overlapStart = Math.max(candStart, itemStart);
    const overlapEnd = Math.min(candEnd, itemEnd);
    if (overlapStart < overlapEnd) {
      clampedOverlaps.push({
        startsAt: Number.isFinite(overlapStart) ? new Date(overlapStart) : null,
        endsAt: Number.isFinite(overlapEnd) ? new Date(overlapEnd) : null,
      });
    }
  }

  const peakConcurrent = computeMaxConcurrentSystemMessages(clampedOverlaps);
  const warning =
    peakConcurrent > SYSTEM_MESSAGE_OVERLAP_WARN_THRESHOLD
      ? `Warning: Up to ${peakConcurrent} system messages overlap during this timebox (recommended maximum is ${SYSTEM_MESSAGE_OVERLAP_WARN_THRESHOLD} at once to keep the top of the page readable).`
      : null;

  return { peakConcurrent, warning };
}

export function evaluateScheduleOverlapWarning(
  messages: SystemMessageRecord[],
  now: Date = new Date()
): { maxConcurrent: number; warning: string | null } {
  // Only count active & upcoming scheduled messages (ignore already-expired history)
  const relevant = messages.filter(
    (m) =>
      evaluateSystemBannerStatus(
        { message: m.message, startsAt: m.startsAt, endsAt: m.endsAt },
        now
      ) !== "EXPIRED"
  );
  const maxConcurrent = computeMaxConcurrentSystemMessages(relevant);
  const warning =
    maxConcurrent > SYSTEM_MESSAGE_OVERLAP_WARN_THRESHOLD
      ? `Warning: Up to ${maxConcurrent} active or scheduled system messages overlap at the same time (recommended maximum is ${SYSTEM_MESSAGE_OVERLAP_WARN_THRESHOLD}).`
      : null;
  return { maxConcurrent, warning };
}

export function pickActiveSystemMessages<T extends SystemMessageRecord>(
  messages: T[],
  now: Date = new Date()
): T[] {
  return messages
    .filter(
      (item) =>
        evaluateSystemBannerStatus(
          { message: item.message, startsAt: item.startsAt, endsAt: item.endsAt },
          now
        ) === "ACTIVE"
    )
    .sort((a, b) => {
      const pA = TONE_PRIORITY[a.tone] ?? 99;
      const pB = TONE_PRIORITY[b.tone] ?? 99;
      if (pA !== pB) return pA - pB;
      const sA = a.startsAt ? a.startsAt.getTime() : Number.NEGATIVE_INFINITY;
      const sB = b.startsAt ? b.startsAt.getTime() : Number.NEGATIVE_INFINITY;
      return sA - sB;
    });
}

export function formatSystemMessageDto(row: SystemMessageRecord, now: Date = new Date()) {
  const status = evaluateSystemBannerStatus(
    { message: row.message, startsAt: row.startsAt, endsAt: row.endsAt },
    now
  );
  return {
    id: row.id,
    message: row.message.trim(),
    tone: row.tone,
    startsAt: row.startsAt ? row.startsAt.toISOString() : null,
    endsAt: row.endsAt ? row.endsAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
    status,
    active: status === "ACTIVE",
  };
}

export function formatEmptyBannerDto() {
  return {
    id: null,
    message: "",
    tone: "INFO",
    startsAt: null,
    endsAt: null,
    updatedAt: null,
    status: "EMPTY" as const,
    active: false,
  };
}
